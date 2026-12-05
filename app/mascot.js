// Lumi, the app's own character: a small round creature with a light bulb antenna.
// Moods: curious, happy, wow, think, sleepy.

const EYES = {
  curious: '<circle cx="47" cy="64" r="9" fill="#fff"/><circle cx="73" cy="64" r="9" fill="#fff"/><circle cx="50" cy="63" r="4.5" fill="#1D1B2F"/><circle cx="76" cy="63" r="4.5" fill="#1D1B2F"/>',
  happy: '<path d="M39 66q8-9 16 0M65 66q8-9 16 0" fill="none" stroke="#1D1B2F" stroke-width="4" stroke-linecap="round"/>',
  wow: '<circle cx="47" cy="62" r="10" fill="#fff"/><circle cx="73" cy="62" r="10" fill="#fff"/><circle cx="47" cy="62" r="5" fill="#1D1B2F"/><circle cx="73" cy="62" r="5" fill="#1D1B2F"/>',
  think: '<circle cx="47" cy="64" r="9" fill="#fff"/><circle cx="73" cy="64" r="9" fill="#fff"/><circle cx="49" cy="59" r="4.5" fill="#1D1B2F"/><circle cx="75" cy="59" r="4.5" fill="#1D1B2F"/>',
  sleepy: '<path d="M39 64q8 6 16 0M65 64q8 6 16 0" fill="none" stroke="#1D1B2F" stroke-width="4" stroke-linecap="round"/>'
};
const MOUTH = {
  curious: '<path d="M54 82q7 5 13 0" fill="none" stroke="#1D1B2F" stroke-width="3.5" stroke-linecap="round"/>',
  happy: '<path d="M49 79q11 13 22 0z" fill="#1D1B2F"/><path d="M54 84q6 4 12 0" fill="#FF7A8A"/>',
  wow: '<ellipse cx="60" cy="84" rx="6" ry="7.5" fill="#1D1B2F"/>',
  think: '<path d="M54 83h12" stroke="#1D1B2F" stroke-width="3.5" stroke-linecap="round"/>',
  sleepy: '<path d="M55 82q5 3 10 0" fill="none" stroke="#1D1B2F" stroke-width="3" stroke-linecap="round"/>'
};

export function lumi(mood = 'curious', { size = 120, cls = '' } = {}) {
  const m = EYES[mood] ? mood : 'curious';
  const glow = m === 'sleepy' ? '#E9D9A6' : '#FFD54A';
  const extra = m === 'sleepy'
    ? '<text x="92" y="34" font-size="16" font-weight="900" fill="#8E86A8" font-family="system-ui">z</text><text x="102" y="22" font-size="12" font-weight="900" fill="#8E86A8" font-family="system-ui">z</text>'
    : m === 'wow' ? '<path d="M24 22l5 7M18 40l8 2M96 22l-5 7M102 40l-8 2" stroke="#FFB300" stroke-width="3.5" stroke-linecap="round"/>' : '';
  return `<svg class="lumi ${m} ${cls}" width="${size}" height="${size}" viewBox="0 0 120 120" aria-hidden="true">
    <path d="M60 30 C 58 22, 64 18, 62 12" fill="none" stroke="#5B3FC8" stroke-width="4" stroke-linecap="round"/>
    <circle class="bulb" cx="62" cy="11" r="8" fill="${glow}" stroke="#E0A800" stroke-width="2"/>
    <ellipse cx="60" cy="112" rx="30" ry="5" fill="#0001"/>
    <path d="M28 98 Q 18 102 16 92" fill="none" stroke="#5B3FC8" stroke-width="7" stroke-linecap="round"/>
    <path d="M92 98 Q 102 102 104 92" fill="none" stroke="#5B3FC8" stroke-width="7" stroke-linecap="round"/>
    <circle cx="60" cy="70" r="40" fill="#7B61FF"/>
    <ellipse cx="60" cy="86" rx="25" ry="19" fill="#A898FF"/>
    <circle cx="36" cy="78" r="6" fill="#FF9EC0" opacity=".7"/><circle cx="84" cy="78" r="6" fill="#FF9EC0" opacity=".7"/>
    ${EYES[m]}${MOUTH[m]}${extra}
  </svg>`;
}
