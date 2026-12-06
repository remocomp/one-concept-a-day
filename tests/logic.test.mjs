import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newProfile, migrate, ensureToday, canOpen, markOpened, markCollected, setGuess, setMission,
  album, todayDone, pendingMission, lisbonDate, resetProgress, schemaCompatible, unlockNext, validPin, isCollected
} from '../app/logic.js';

const C = [
  { id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }, { id: 'd', n: 4 }
];

test('Lisbon date is a plain calendar date', () => {
  assert.equal(lisbonDate(new Date('2026-12-05T23:30:00Z')), '2026-12-05');
  assert.equal(lisbonDate(new Date('2026-07-01T23:30:00Z')), '2026-07-02'); // summer time, UTC+1
});

test('one concept per day, the same one all day', () => {
  const p = newProfile();
  assert.equal(ensureToday(p, C, '2026-12-05'), 'a');
  markOpened(p, 'a', '2026-12-05');
  markCollected(p, 'a', '2026-12-05');
  assert.equal(ensureToday(p, C, '2026-12-05'), 'a', 'still a, even after collecting');
  assert.equal(todayDone(p, '2026-12-05'), true);
});

test('the next concept cannot be opened before its day', () => {
  const p = newProfile();
  ensureToday(p, C, '2026-12-05');
  markCollected(p, 'a', '2026-12-05');
  assert.equal(canOpen(p, 'b', '2026-12-05'), false);
  assert.equal(canOpen(p, 'a', '2026-12-05'), true, 'collected concepts can be replayed');
  assert.equal(ensureToday(p, C, '2026-12-06'), 'b');
  assert.equal(canOpen(p, 'b', '2026-12-06'), true);
  assert.equal(canOpen(p, 'c', '2026-12-06'), false);
});

test('a missed day loses nothing', () => {
  const p = newProfile();
  ensureToday(p, C, '2026-12-05'); // never opened
  assert.equal(ensureToday(p, C, '2026-12-08'), 'a');
});

test('a concept left unfinished comes back the next day instead of a new one', () => {
  const p = newProfile();
  ensureToday(p, C, '2026-12-05');
  markOpened(p, 'a', '2026-12-05');
  assert.equal(ensureToday(p, C, '2026-12-06'), 'a');
  assert.equal(canOpen(p, 'b', '2026-12-06'), false);
});

test('new concepts added later go to the end of the line', () => {
  const p = newProfile();
  C.forEach((c, i) => { const d = `2026-12-0${i + 1}`; ensureToday(p, C, d); markCollected(p, c.id, d); });
  assert.equal(ensureToday(p, C, '2026-12-09'), null, 'nothing left');
  const more = [...C, { id: 'e', n: 5 }];
  assert.equal(ensureToday(p, more, '2026-12-10'), 'e');
});

test('first guess counts', () => {
  const p = newProfile();
  setGuess(p, 'a', 2);
  setGuess(p, 'a', 0);
  assert.equal(p.seen.a.guess, 2);
});

test('album keeps collection order', () => {
  const p = newProfile();
  markCollected(p, 'c', '2026-12-01');
  markCollected(p, 'a', '2026-12-02');
  assert.deepEqual(album(p, C).map((c) => c.id), ['c', 'a']);
});

test('pending mission: yesterday, unanswered, not older than 3 days', () => {
  const p = newProfile();
  markCollected(p, 'a', '2026-12-04');
  assert.equal(pendingMission(p, C, '2026-12-04'), null, 'not on the same day');
  assert.equal(pendingMission(p, C, '2026-12-05').id, 'a');
  setMission(p, 'a', false);
  assert.equal(pendingMission(p, C, '2026-12-05'), null);
  markCollected(p, 'b', '2026-11-20');
  assert.equal(pendingMission(p, C, '2026-12-05'), null, 'too old');
});

test('migrate and reset keep settings', () => {
  const p = migrate({ settings: { read: 'he' }, seen: { a: { collected: '2026-12-01' } } });
  assert.equal(p.settings.read, 'he');
  assert.equal(p.settings.listen, 'he');
  assert.equal(p.settings.autoRead, true);
  const r = resetProgress(p);
  assert.equal(r.settings.read, 'he');
  assert.deepEqual(r.seen, {});
  assert.equal(migrate(null).v, 1);
});

test('parent unlock opens the next concept today, and again if asked', () => {
  const p = newProfile();
  ensureToday(p, C, '2026-12-06');
  markOpened(p, 'a', '2026-12-06'); // a concept the child had already seen
  assert.equal(unlockNext(p, C, '2026-12-06'), 'b');
  assert.equal(isCollected(p, 'a'), true, 'the skipped concept goes into the album');
  assert.equal(canOpen(p, 'b', '2026-12-06'), true);
  assert.equal(ensureToday(p, C, '2026-12-06'), 'b', 'stays for the rest of the day');
  markCollected(p, 'b', '2026-12-06');
  assert.equal(unlockNext(p, C, '2026-12-06'), 'c', 'a second extra concept the same day');
  assert.equal(ensureToday(p, C, '2026-12-07'), 'c', 'tomorrow continues from where we are');
});

test('parent code is exactly four digits', () => {
  assert.equal(validPin('1234'), true);
  assert.equal(validPin('123'), false);
  assert.equal(validPin('12a4'), false);
  assert.equal(validPin(null), false);
});

test('schema check', () => {
  assert.equal(schemaCompatible({ schema: 1, concepts: [] }, 1), true);
  assert.equal(schemaCompatible({ schema: 2, concepts: [] }, 1), false);
  assert.equal(schemaCompatible(null, 1), false);
});
