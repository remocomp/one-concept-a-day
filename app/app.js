import {
  lisbonDate, newProfile, migrate, resetProgress, ensureToday, canOpen, isCollected, markOpened,
  setGuess, markCollected, setMission, album, todayDone, pendingMission, schemaCompatible, unlockNext, validPin
} from './logic.js';
import { lumi } from './mascot.js';

const SUPPORTED_SCHEMA = 1;
const LS_PROFILE = 'ocad.profile.v1';
const LS_BUNDLE = 'ocad.lastGoodBundle';
const LANGS = ['he', 'pt', 'en'];
const LANG_LABEL = { he: 'עברית', pt: 'Português', en: 'English' };
const VOICE_LANG = { he: ['he', 'iw'], pt: ['pt-PT', 'pt'], en: ['en-GB', 'en'] };
const CAT = {
  thinking: { icon: '🧠', color: '#6A4DE0' },
  money: { icon: '🪙', color: '#D98E04' },
  people: { icon: '🤝', color: '#E0457B' },
  science: { icon: '🔬', color: '#1E7FD8' },
  nature: { icon: '🌿', color: '#2E9550' },
  body: { icon: '🫀', color: '#E0533D' },
  math: { icon: '🔢', color: '#00897B' },
  creativity: { icon: '🎨', color: '#EE6A1A' },
  ethics: { icon: '⚖️', color: '#8D5A3B' },
  growth: { icon: '🌱', color: '#5E9E2E' }
};
// The steps of one concept, in order.
const FLOW = ['hook', 'story0', 'story1', 'story2', 'reveal', 'mission', 'dinner'];

const ICON = {
  speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>',
  globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  next: '<svg class="dirflip" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg class="dirflip" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  replay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><path d="M3 4v5h5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

let bundle = null;
let concepts = [];
let profile = null;
let view = { name: 'loading' };
let sayReg = {};
let mainKey = null;
let pendingUpdate = null;
let resetArmed = false;
let gesture = false; // true while handling a tap, so narration may start on its own

const $app = document.getElementById('app');

// ---------- storage ----------

function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* full or blocked */ } }
function save() { store(LS_PROFILE, profile); }

// ---------- text and audio ----------

const R = () => profile.settings.read;
const H = () => profile.settings.listen;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function t(key, vars) {
  const s = bundle.ui[key]?.[R()] ?? bundle.ui[key]?.en ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : s;
}
const L = (obj) => obj?.[R()] ?? obj?.en ?? '';
const byId = (id) => concepts.find((c) => c.id === id);
const today = () => lisbonDate();

// Register something sayable and return a speaker button for it.
function spk(parts, { big = false, main = false } = {}) {
  const k = 's' + Object.keys(sayReg).length;
  sayReg[k] = parts;
  if (main) mainKey = k;
  return `<button class="spk${big ? ' big' : ''}" data-act="say" data-k="${k}" aria-label="${esc(t('listenBtn'))}">${ICON.speaker}</button>`;
}
const uiPart = (key) => ({ text: bundle.ui[key], audio: bundle.uiAudio?.[key] });
const cPart = (c, field, text) => ({ text, audio: c.audio?.[field] });

const player = new Audio();
player.preload = 'auto';
let queue = [];
let activeBtn = null;
let sessionId = 0;

function stopAudio() {
  sessionId++;
  queue = [];
  player.onended = null;
  player.onerror = null;
  try { player.pause(); } catch { /* ignore */ }
  try { speechSynthesis.cancel(); } catch { /* ignore */ }
  if (activeBtn) { activeBtn.classList.remove('playing'); activeBtn.innerHTML = ICON.speaker; }
  activeBtn = null;
}

function pickVoice(lang) {
  let voices = [];
  try { voices = speechSynthesis.getVoices(); } catch { return null; }
  for (const pref of VOICE_LANG[lang]) {
    const v = voices.find((x) => x.lang && x.lang.replace('_', '-').toLowerCase().startsWith(pref.toLowerCase()));
    if (v) return v;
  }
  return null;
}

function playNext(sid) {
  if (sid !== sessionId) return;
  const part = queue.shift();
  if (!part) { stopAudio(); return; }
  const lang = H();
  const src = part.audio?.[lang];
  const text = part.text?.[lang] || '';
  const fallback = () => {
    if (sid !== sessionId) return;
    const voice = pickVoice(lang);
    if (!voice || !text) { playNext(sid); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.9;
    u.onend = () => playNext(sid);
    u.onerror = () => playNext(sid);
    speechSynthesis.speak(u);
  };
  if (src) {
    player.src = src;
    player.onended = () => playNext(sid);
    player.onerror = fallback;
    player.play().catch(fallback);
  } else {
    fallback();
  }
}

function say(btn, parts) {
  const wasActive = btn === activeBtn;
  stopAudio();
  if (wasActive) return; // second tap stops
  activeBtn = btn;
  btn.classList.add('playing');
  btn.innerHTML = ICON.stop;
  queue = Array.isArray(parts) ? [...parts] : [parts];
  playNext(sessionId);
}

function autoSay() {
  if (!gesture || !profile.settings.autoRead || !mainKey) return;
  const btn = $app.querySelector(`[data-k="${mainKey}"]`);
  if (btn) say(btn, sayReg[mainKey]);
}

// ---------- pieces ----------

function topbar(center = '', { left = 'home' } = {}) {
  const leftBtn = left === 'home'
    ? `<button class="ic" data-act="home" aria-label="${esc(t('close'))}">${ICON.close}</button>`
    : '<span class="ic ghost"></span>';
  return `<header class="top">${leftBtn}<div class="mid">${center}</div>
    <button class="ic" data-act="settings" aria-label="${esc(t('settings'))}">${ICON.globe}<span class="lng">${R().toUpperCase()}·${H().toUpperCase()}</span></button></header>`;
}

function progress(step) {
  let s = '';
  FLOW.forEach((_, i) => { s += `<i class="${i < step ? 'done' : i === step ? 'now' : ''}"></i>`; });
  return `<div class="prog">${s}</div>`;
}

function bar({ backOk = true, nextLabel = '' } = {}) {
  return `<nav class="bar">
    ${backOk ? `<button class="nav-back" data-act="back" aria-label="${esc(t('back'))}">${ICON.back}</button>` : '<span></span>'}
    <button class="go" data-act="next" aria-label="${esc(t('next'))}">${nextLabel ? esc(nextLabel) + ' ' : ''}${ICON.next}</button></nav>`;
}

function catTag(c) {
  return `<span class="tag">${CAT[c.cat].icon} ${esc(t('cat.' + c.cat))}</span>`;
}

function card(c, { big = false, act = 'card' } = {}) {
  const s = profile.seen[c.id] || {};
  return `<button class="ccard${big ? ' big' : ''}" data-act="${act}" data-id="${c.id}" style="--cc:${CAT[c.cat].color}">
    <span class="num">#${c.n}</span>${s.mission ? '<span class="star">⭐</span>' : ''}
    <span class="em">${c.emoji}</span>
    <span class="ct">${esc(L(c.title))}</span>
    <span class="cat">${CAT[c.cat].icon}</span></button>`;
}

// ---------- screens ----------

function homeView() {
  const id = profile.today.id;
  const c = id ? byId(id) : null;
  const done = todayDone(profile, today());
  const mine = album(profile, concepts);
  const stars = mine.filter((x) => profile.seen[x.id]?.mission).length;
  const pend = pendingMission(profile, concepts, today());

  let hero;
  if (!c) {
    hero = `<div class="hero-box">${lumi('happy', { size: 120, cls: 'bob' })}
      <div class="say-row">${spk(uiPart('allDone'), { big: true, main: true })}<p class="lead">${esc(t('allDone'))}</p></div></div>`;
  } else if (done) {
    hero = `<div class="hero-box">${lumi('sleepy', { size: 110 })}
      <div class="say-row">${spk(uiPart('doneToday'), { big: true, main: true })}<p class="lead">${esc(t('doneToday'))}</p></div>
      <div class="mini-mission" style="--cc:${CAT[c.cat].color}"><b>🎯 ${esc(t('todaysMission'))}</b>
        <div class="say-row">${spk(cPart(c, 'mission', c.mission))}<p>${esc(L(c.mission))}</p></div></div></div>`;
  } else {
    const started = !!profile.seen[c.id]?.opened;
    hero = `<div class="hero-box today" style="--cc:${CAT[c.cat].color}">${lumi('curious', { size: 130, cls: 'bob' })}
      <div class="say-row">${spk(uiPart('todayWaiting'), { big: true, main: true })}<p class="lead">${esc(t('todayWaiting'))}</p></div>
      <button class="go wide" data-act="openToday">${esc(started ? t('continue') : t('open'))} ${ICON.next}</button></div>`;
  }

  const ask = pend ? `<div class="ask" style="--cc:${CAT[pend.cat].color}">
      <div class="ask-head">${card(pend)}<div><div class="say-row">${spk(uiPart('missionAsk'))}<h3>${esc(t('missionAsk'))}</h3></div>
      <p class="small">${esc(L(pend.mission))}</p></div></div>
      <div class="two"><button class="go" data-act="mission" data-id="${pend.id}" data-v="1">⭐ ${esc(t('yesDid'))}</button>
      <button class="alt" data-act="mission" data-id="${pend.id}" data-v="0">${esc(t('notYet'))}</button></div></div>` : '';

  // A few face-down cards show there is more to come.
  const locked = Math.min(mine.length ? (done ? 1 : 0) : 3, concepts.length - mine.length);
  let lockHtml = '';
  for (let i = 0; i < locked; i++) {
    lockHtml += `<div class="ccard locked"><span class="em">❔</span><span class="ct">${i === 0 && done ? esc(t('tomorrow')) : ''}</span></div>`;
  }

  return `<section class="screen home">
    ${topbar(`<span class="brand">${esc(t('appName'))}</span>`, { left: 'none' })}
    ${ask}
    ${hero}
    <div class="sec"><h2>📒 ${esc(t('album'))}</h2><span class="count">${esc(t('albumCount', { a: mine.length, b: concepts.length }))}${stars ? ` · ⭐ ${stars}` : ''}</span></div>
    ${mine.length ? '' : `<p class="muted">${esc(t('albumEmpty'))}</p>`}
    <div class="grid">${lockHtml}${[...mine].reverse().map((x) => card(x)).join('')}</div>
  </section>`;
}

function hookView(c) {
  const g = profile.seen[c.id]?.guess;
  const parts = [cPart(c, 'hook', c.hook), ...c.options.map((o, i) => cPart(c, 'options.' + i, o)), uiPart('guessFirst')];
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(progress(0))}
    <div class="flow-body">
      <div class="hook-top">${lumi('think', { size: 96, cls: 'bob' })}${catTag(c)}</div>
      <div class="say-row">${spk(parts, { big: true, main: true })}<h1 class="q">${esc(L(c.hook))}</h1></div>
      <p class="muted center">${esc(t('guessFirst'))}</p>
      <div class="opts">${c.options.map((o, i) => `<button class="opt${g === i ? ' sel' : ''}" data-act="guess" data-i="${i}"><span class="ol">${(R() === 'he' ? 'אבג' : 'ABC')[i]}</span>${esc(L(o))}</button>`).join('')}</div>
    </div></section>`;
}

function storyView(c, i) {
  const s = c.story[i];
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(progress(1 + i))}
    <div class="flow-body">
      <div class="scene"><div class="emo">${s.scene}</div>${lumi(s.mood || (i === 2 ? 'wow' : 'curious'), { size: 84, cls: 'peek' })}</div>
      <div class="say-row">${spk(cPart(c, 'story.' + i, s.say), { big: true, main: true })}<p class="story">${esc(L(s.say))}</p></div>
    </div>
    ${bar()}</section>`;
}

function revealView(c) {
  const g = profile.seen[c.id]?.guess;
  let resKey = 'noWrong';
  if (c.answer !== null && c.answer !== undefined && g !== undefined && g !== null) resKey = g === c.answer ? 'right' : 'surprise';
  else if (c.answer !== null && c.answer !== undefined) resKey = null;
  const ans = c.answer !== null && c.answer !== undefined
    ? `<div class="answer">✅ ${esc(L(c.options[c.answer]))}</div>` : '';
  const parts = [...(resKey ? [uiPart(resKey)] : []), uiPart('todayConcept'), cPart(c, 'title', c.title), cPart(c, 'idea', c.idea), cPart(c, 'reveal', c.reveal)];
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(progress(4))}
    <div class="flow-body">
      ${resKey ? `<div class="result ${resKey}">${resKey === 'right' ? '🎉' : resKey === 'surprise' ? '😮' : '💭'} ${esc(t(resKey))}</div>` : ''}
      ${ans}
      <div class="concept-head"><span class="bigemo">${c.emoji}</span><div><p class="eyebrow">${esc(t('todayConcept'))}</p><h1>${esc(L(c.title))}</h1></div></div>
      <div class="idea"><b>💡 ${esc(t('theIdea'))}</b><p>${esc(L(c.idea))}</p></div>
      <div class="say-row">${spk(parts, { big: true, main: true })}<p class="story small">${esc(L(c.reveal))}</p></div>
    </div>
    ${bar()}</section>`;
}

function missionView(c) {
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(progress(5))}
    <div class="flow-body center-col">
      <div class="badge-big">🎯</div>
      <h2>${esc(t('mission'))}</h2>
      <div class="say-row">${spk([uiPart('mission'), cPart(c, 'mission', c.mission), uiPart('missionTip')], { big: true, main: true })}<p class="lead">${esc(L(c.mission))}</p></div>
      <p class="muted">${esc(t('missionTip'))}</p>
    </div>
    ${bar()}</section>`;
}

function dinnerView(c) {
  const replay = view.replay;
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(progress(6))}
    <div class="flow-body center-col">
      <div class="badge-big">🍽️</div>
      <h2>${esc(t('dinner'))}</h2>
      <div class="say-row">${spk([uiPart('dinner'), cPart(c, 'dinner', c.dinner)], { big: true, main: true })}<p class="lead">${esc(L(c.dinner))}</p></div>
    </div>
    <nav class="bar"><button class="nav-back" data-act="back" aria-label="${esc(t('back'))}">${ICON.back}</button>
      ${replay ? `<button class="go" data-act="home">${esc(t('home'))} ${ICON.next}</button>`
        : `<button class="go" data-act="collect">🃏 ${esc(t('collect'))}</button>`}</nav></section>`;
}

function collectedView(c) {
  return `<section class="screen flow center-screen" style="--cc:${CAT[c.cat].color}">
    ${topbar('', { left: 'none' })}
    <div class="flow-body center-col">
      <div class="burst">${card(c, { big: true, act: 'card' })}</div>
      <div class="say-row">${spk([uiPart('collectedSay'), uiPart('seeYouTomorrow')], { big: true, main: true })}<h2>${esc(t('collected', { n: c.n }))}</h2></div>
      <p class="muted">${esc(t('seeYouTomorrow'))}</p>
      <button class="go wide" data-act="home">📒 ${esc(t('album'))} ${ICON.next}</button>
    </div></section>`;
}

function cardView(c) {
  const s = profile.seen[c.id] || {};
  return `<section class="screen flow" style="--cc:${CAT[c.cat].color}">
    ${topbar(`<span class="crumb">#${c.n} · ${esc(L(c.title))}</span>`)}
    <div class="flow-body">
      <div class="concept-head"><span class="bigemo">${c.emoji}</span><div>${catTag(c)}<h1>${esc(L(c.title))}</h1></div></div>
      <div class="idea"><div class="say-row">${spk([cPart(c, 'title', c.title), cPart(c, 'idea', c.idea)], { main: true })}<p>${esc(L(c.idea))}</p></div></div>
      <div class="mini-mission"><b>🎯 ${esc(t('mission'))}</b><div class="say-row">${spk(cPart(c, 'mission', c.mission))}<p>${esc(L(c.mission))}</p></div>
        <button class="star-btn${s.mission ? ' sel' : ''}" data-act="mission" data-id="${c.id}" data-v="${s.mission ? 0 : 1}">${s.mission ? '⭐' : '☆'} ${esc(t('missionStar'))}</button></div>
      <div class="mini-mission"><b>🍽️ ${esc(t('dinner'))}</b><div class="say-row">${spk(cPart(c, 'dinner', c.dinner))}<p>${esc(L(c.dinner))}</p></div></div>
      <button class="alt wide" data-act="replay" data-id="${c.id}">${ICON.replay} ${esc(t('playAgain'))}</button>
    </div></section>`;
}

// The parents area sits behind a 4 digit code that the parents choose.
function pinForm(id, label, { confirm = false } = {}) {
  const field = (name, ph) => `<input class="pin" name="${name}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="${ph}" aria-label="${esc(label)}">`;
  return `<form class="pinform" data-form="${id}"><label>${esc(label)}</label>
    <div class="pinrow">${field('a', '••••')}${confirm ? field('b', '••••') : ''}<button class="go" type="submit">${esc(t('ok'))}</button></div>
    ${view.pMsg ? `<p class="pmsg">${esc(t(view.pMsg))}</p>` : ''}</form>`;
}

function parentsPanel(waiting) {
  const pin = profile.settings.parentPin;
  if (!pin || view.pState === 'set') return pinForm('set', t('setCode'), { confirm: true });
  if (view.pState === 'forgot') return pinForm('forgot', t('forgotQ'));
  if (!view.pOk) {
    return `${pinForm('enter', t('enterCode'))}<button class="linkbtn" data-act="pForgot">${esc(t('forgotCode'))}</button>`;
  }
  return `<p>${esc(t('parentsNote'))}</p>
    <p><b>${esc(t('waitingCount', { n: waiting }))}</b></p>
    ${waiting ? `<button class="go wide" data-act="unlockNext">🔓 ${esc(t('unlockNext'))}</button><p class="small">${esc(t('unlockNote'))}</p>` : ''}
    <button class="alt" data-act="pChange">${esc(t('changeCode'))}</button>
    <button class="danger" data-act="reset">${esc(resetArmed ? t('resetConfirm') : t('resetProgress'))}</button>
    <p class="ver">${esc(t('version'))}: ${esc(bundle.release)}</p>`;
}

function settingsView() {
  const row = (kind) => `<div class="langs">${LANGS.map((l) => `<button class="${profile.settings[kind] === l ? 'sel' : ''}" data-act="lang" data-kind="${kind}" data-l="${l}" lang="${l}">${LANG_LABEL[l]}</button>`).join('')}</div>`;
  const ar = profile.settings.autoRead;
  const waiting = concepts.filter((c) => !isCollected(profile, c.id)).length;
  return `<section class="screen settings">
    <header class="top"><button class="ic" data-act="closeSettings" aria-label="${esc(t('close'))}">${ICON.close}</button><div class="mid"><span class="brand">${esc(t('settings'))}</span></div><span class="ic ghost"></span></header>
    <div class="set-body">
      <h2>📖 ${esc(t('read'))}</h2>${row('read')}
      <h2>🔊 ${esc(t('listen'))}</h2>${row('listen')}
      <h2>🗣️ ${esc(t('autoRead'))}</h2>
      <div class="langs"><button class="${ar ? 'sel' : ''}" data-act="auto" data-v="1">${esc(t('on'))}</button><button class="${!ar ? 'sel' : ''}" data-act="auto" data-v="0">${esc(t('off'))}</button></div>
      <details class="parents"${view.pOpen ? ' open' : ''}><summary data-act="pToggle">🔒 ${esc(t('forParents'))}</summary>
        ${parentsPanel(waiting)}
      </details>
    </div></section>`;
}

function errorView() {
  return `<section class="screen center-screen"><div class="center-col">${lumi('think')}
    <button class="go" data-act="reload">${ICON.replay}</button></div></section>`;
}

function render() {
  stopAudio();
  sayReg = {};
  mainKey = null;
  document.documentElement.lang = R();
  document.documentElement.dir = R() === 'he' ? 'rtl' : 'ltr';
  const c = view.id ? byId(view.id) : null;
  let html;
  switch (view.name) {
    case 'flow': {
      const step = FLOW[view.step];
      if (step === 'hook') html = hookView(c);
      else if (step.startsWith('story')) html = storyView(c, Number(step.slice(5)));
      else if (step === 'reveal') html = revealView(c);
      else if (step === 'mission') html = missionView(c);
      else html = dinnerView(c);
      break;
    }
    case 'collected': html = collectedView(c); break;
    case 'card': html = cardView(c); break;
    case 'settings': html = settingsView(); break;
    case 'error': html = errorView(); break;
    default: html = homeView();
  }
  $app.innerHTML = html;
  window.scrollTo(0, 0);
  autoSay();
}

const inFlow = () => view.name === 'flow';

function go(next) {
  view = next;
  if (!inFlow() && pendingUpdate) { applyUpdate(); return; }
  render();
}

function goHome() {
  ensureToday(profile, concepts, today());
  save();
  go({ name: 'home' });
}

function openConcept(id, replay = false) {
  if (!canOpen(profile, id, today())) { goHome(); return; }
  if (!replay) { markOpened(profile, id, today()); save(); }
  go({ name: 'flow', id, step: 0, replay });
}

// Download today's narration in the background, so it also works offline.
function prefetchAudio() {
  if (!navigator.onLine) return;
  const c = profile.today.id && byId(profile.today.id);
  const urls = new Set(Object.values(bundle.uiAudio || {}).map((a) => a[H()]).filter(Boolean));
  if (c) Object.values(c.audio || {}).forEach((a) => a[H()] && urls.add(a[H()]));
  const list = [...urls];
  let i = 0;
  const next = () => { if (i < list.length) fetch(list[i++]).catch(() => {}).finally(next); };
  for (let k = 0; k < 3; k++) next();
}

// ---------- events ----------

$app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  const c = view.id ? byId(view.id) : null;
  gesture = true;
  try {
    switch (act) {
      case 'say': say(b, sayReg[b.dataset.k]); break;
      case 'home': goHome(); break;
      case 'openToday': openConcept(profile.today.id); break;
      case 'card': go({ name: 'card', id: b.dataset.id }); break;
      case 'replay': openConcept(b.dataset.id, true); break;
      case 'guess':
        if (!view.replay) { setGuess(profile, c.id, Number(b.dataset.i)); save(); }
        go({ ...view, step: 1 });
        break;
      case 'next': go({ ...view, step: Math.min(view.step + 1, FLOW.length - 1) }); break;
      case 'back': go({ ...view, step: Math.max(0, view.step - 1) }); break;
      case 'collect':
        markCollected(profile, c.id, today()); save();
        go({ name: 'collected', id: c.id });
        break;
      case 'mission': {
        const v = b.dataset.v === '1';
        setMission(profile, b.dataset.id, v); save();
        if (v) {
          render();
          const btn = document.createElement('button');
          say(btn, uiPart('missionDone'));
        } else render();
        break;
      }
      case 'settings': view = { name: 'settings', back: view }; resetArmed = false; render(); break;
      case 'closeSettings': view = view.back || { name: 'home' }; render(); break;
      case 'lang': profile.settings[b.dataset.kind] = b.dataset.l; save(); render(); if (b.dataset.kind === 'listen') prefetchAudio(); break;
      case 'auto': profile.settings.autoRead = b.dataset.v === '1'; save(); render(); break;
      case 'reset':
        if (!resetArmed) { resetArmed = true; render(); break; }
        resetArmed = false; profile = resetProgress(profile); ensureToday(profile, concepts, today()); save();
        b.textContent = t('resetDone'); setTimeout(() => go({ name: 'home' }), 900); break;
      case 'reload': location.reload(); break;
      case 'pToggle': e.preventDefault(); view.pOpen = !view.pOpen; view.pMsg = null; render(); $app.querySelector('.parents')?.scrollIntoView({ block: 'start' }); break;
      case 'pForgot': view.pState = 'forgot'; view.pMsg = null; render(); $app.querySelector('.parents')?.scrollIntoView({ block: 'start' }); break;
      case 'pChange': view.pState = 'set'; view.pMsg = null; render(); $app.querySelector('.parents')?.scrollIntoView({ block: 'start' }); break;
      case 'unlockNext':
        if (!view.pOk) break;
        unlockNext(profile, concepts, today()); save(); prefetchAudio();
        go({ name: 'home' });
        break;
    }
  } finally {
    gesture = false;
  }
});

$app.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const a = f.elements.a?.value.trim();
  const b = f.elements.b?.value.trim();
  view.pMsg = null;
  switch (f.dataset.form) {
    case 'set':
      if (!validPin(a)) view.pMsg = 'codeFormat';
      else if (a !== b) view.pMsg = 'codeMismatch';
      else { profile.settings.parentPin = a; save(); view.pState = null; view.pOk = true; }
      break;
    case 'enter':
      if (a === profile.settings.parentPin) view.pOk = true;
      else view.pMsg = 'wrongCode';
      break;
    case 'forgot':
      if (a === '84') { delete profile.settings.parentPin; save(); view.pState = 'set'; }
      else view.pMsg = 'wrongAnswer';
      break;
  }
  render();
  $app.querySelector('.parents')?.scrollIntoView({ block: 'start' });
  if (view.pMsg) $app.querySelector('.pin')?.focus();
});

// ---------- updates (service worker) ----------

function applyUpdate() {
  const w = pendingUpdate;
  pendingUpdate = null;
  if (!w) return;
  $app.insertAdjacentHTML('beforeend', `<div class="toast">${esc(t('updateReady'))}</div>`);
  w.postMessage('skipWaiting');
}

function watchWorker(reg) {
  const offer = (w) => {
    if (!w || !navigator.serviceWorker.controller) return;
    pendingUpdate = w;
    if (!inFlow()) applyUpdate(); // a concept in progress finishes on its current version
  };
  if (reg.waiting) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w && w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
  });
}

if ('serviceWorker' in navigator) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      watchWorker(reg);
      reg.update().catch(() => {});
    }).catch(() => {});
  });
}

// ---------- boot ----------

async function boot() {
  profile = migrate(load(LS_PROFILE) || newProfile());
  try {
    const res = await fetch('content/bundle.json', { cache: 'no-cache' });
    const b = await res.json();
    if (!schemaCompatible(b, SUPPORTED_SCHEMA)) throw new Error('schema');
    bundle = b;
    store(LS_BUNDLE, b);
  } catch {
    const last = load(LS_BUNDLE);
    if (schemaCompatible(last, SUPPORTED_SCHEMA)) bundle = last;
  }
  if (!bundle) { bundle = { ui: {} }; view = { name: 'error' }; render(); return; }
  concepts = bundle.concepts;
  ensureToday(profile, concepts, today());
  save();
  view = { name: 'home' };
  render();
  setTimeout(prefetchAudio, 1500);
  try { speechSynthesis.getVoices(); } catch { /* warm up voice list */ }

  // A new day while the app stays open: show the new concept when returning to it.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { stopAudio(); return; }
    if (profile.today.date !== today() && !inFlow()) {
      ensureToday(profile, concepts, today()); save(); prefetchAudio();
      go({ name: 'home' });
    }
  });
}

boot();
