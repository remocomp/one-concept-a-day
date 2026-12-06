// Pure logic: no DOM. Shared by the app and by the tests (node --test).
//
// The rule: exactly one new concept per calendar day (Lisbon time). Concepts come in a
// fixed order (field "n"). A day's concept stays the same all day. If a day is missed,
// nothing is lost: the next day shows the next concept that was never opened.
// Concepts already collected can be opened again at any time from the album.

export const PROFILE_VERSION = 1;

export function lisbonDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d);
}

export function newProfile() {
  return {
    v: PROFILE_VERSION,
    settings: { read: 'pt', listen: 'he', autoRead: true },
    today: { date: null, id: null },
    seen: {} // id -> { opened, collected, guess, mission: true | false | undefined }
  };
}

export function migrate(p) {
  if (!p || typeof p !== 'object') return newProfile();
  const base = newProfile();
  return {
    ...base,
    ...p,
    v: PROFILE_VERSION,
    settings: { ...base.settings, ...(p.settings || {}) },
    today: p.today && typeof p.today === 'object' ? p.today : base.today,
    seen: p.seen && typeof p.seen === 'object' ? p.seen : {}
  };
}

export function resetProgress(p) {
  const fresh = newProfile();
  fresh.settings = { ...p.settings };
  return fresh;
}

export const ordered = (concepts) => [...concepts].sort((a, b) => a.n - b.n);

const st = (p, id) => p.seen[id] || {};

// The concept for this date. Chosen once per day and kept for the whole day.
export function ensureToday(p, concepts, date = lisbonDate()) {
  const exists = (id) => concepts.some((c) => c.id === id);
  if (p.today.date === date && p.today.id && exists(p.today.id)) return p.today.id;
  if (p.today.date === date && p.today.id && !exists(p.today.id) && st(p, p.today.id).opened) {
    // Today's concept was opened but removed in an update: the day is still used up.
    return p.today.id;
  }
  // The first concept not yet collected. One left unfinished comes back the next day.
  const next = ordered(concepts).find((c) => !st(p, c.id).collected);
  p.today = { date, id: next ? next.id : null };
  return p.today.id;
}

export const isCollected = (p, id) => !!st(p, id).collected;
export const isTodays = (p, id, date = lisbonDate()) => p.today.date === date && p.today.id === id;

// A concept can be opened if it is today's, or if it was collected before.
export function canOpen(p, id, date = lisbonDate()) {
  return isTodays(p, id, date) || isCollected(p, id);
}

export function markOpened(p, id, date = lisbonDate()) {
  const s = (p.seen[id] = p.seen[id] || {});
  if (!s.opened) s.opened = date;
}

export function setGuess(p, id, i) {
  const s = (p.seen[id] = p.seen[id] || {});
  if (s.guess === undefined || s.guess === null) s.guess = i; // the first guess is the one that counts
}

export function markCollected(p, id, date = lisbonDate()) {
  const s = (p.seen[id] = p.seen[id] || {});
  if (!s.opened) s.opened = date;
  if (!s.collected) s.collected = date;
}

export function setMission(p, id, done) {
  const s = (p.seen[id] = p.seen[id] || {});
  s.mission = done;
}

// Parent override: today's concept goes into the album (if it isn't already) and the next
// concept in line opens now. Can be used more than once a day. Returns the new id, or null.
export function unlockNext(p, concepts, date = lisbonDate()) {
  ensureToday(p, concepts, date);
  if (p.today.id && !isCollected(p, p.today.id)) markCollected(p, p.today.id, date);
  const next = ordered(concepts).find((c) => !st(p, c.id).collected);
  p.today = { date, id: next ? next.id : null };
  return p.today.id;
}

export const validPin = (s) => /^\d{4}$/.test(String(s ?? ''));

// Album: collected concepts in the order they were collected.
export function album(p, concepts) {
  return ordered(concepts)
    .filter((c) => isCollected(p, c.id))
    .sort((a, b) => (st(p, a.id).collected < st(p, b.id).collected ? -1 : st(p, a.id).collected > st(p, b.id).collected ? 1 : a.n - b.n));
}

export function todayDone(p, date = lisbonDate()) {
  return p.today.date === date && !!p.today.id && isCollected(p, p.today.id);
}

// The most recent mission from an earlier day that nobody has answered yet (at most 3 days old).
export function pendingMission(p, concepts, date = lisbonDate()) {
  const limit = new Date(date + 'T12:00:00Z');
  limit.setUTCDate(limit.getUTCDate() - 3);
  const oldest = limit.toISOString().slice(0, 10);
  const list = album(p, concepts).filter((c) => {
    const s = st(p, c.id);
    return s.collected < date && s.collected >= oldest && s.mission === undefined;
  });
  return list.length ? list[list.length - 1] : null;
}

export function schemaCompatible(bundle, supported) {
  return !!bundle && Number.isInteger(bundle.schema) && bundle.schema === supported && Array.isArray(bundle.concepts);
}
