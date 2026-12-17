export const MAJOR_ARCANA = [
  { numeral: '0', name: 'THE FOOL', jp: '愚者', accent: '#00D4FF' },
  { numeral: 'I', name: 'MAGICIAN', jp: '魔術師', accent: '#FF3B5C' },
  { numeral: 'II', name: 'PRIESTESS', jp: '女教皇', accent: '#38BDF8' },
  { numeral: 'III', name: 'EMPRESS', jp: '女帝', accent: '#F472B6' },
  { numeral: 'IV', name: 'EMPEROR', jp: '皇帝', accent: '#60A5FA' },
  { numeral: 'V', name: 'HIEROPHANT', jp: '法王', accent: '#A78BFA' },
  { numeral: 'VI', name: 'LOVERS', jp: '恋愛', accent: '#EC4899' },
  { numeral: 'VII', name: 'CHARIOT', jp: '戦車', accent: '#06B6D4' },
  { numeral: 'VIII', name: 'JUSTICE', jp: '正義', accent: '#3B82F6' },
  { numeral: 'IX', name: 'HERMIT', jp: '隠者', accent: '#22D3EE' },
  { numeral: 'X', name: 'FORTUNE', jp: '運命', accent: '#818CF8' },
  { numeral: 'XI', name: 'STRENGTH', jp: '剛毅', accent: '#F43F5E' },
  { numeral: 'XII', name: 'HANGED MAN', jp: '刑死者', accent: '#0EA5E9' },
  { numeral: 'XIII', name: 'DEATH', jp: '死神', accent: '#2563EB' },
  { numeral: 'XIV', name: 'TEMPERANCE', jp: '節制', accent: '#2DD4BF' },
  { numeral: 'XV', name: 'DEVIL', jp: '悪魔', accent: '#E11D48' },
  { numeral: 'XVI', name: 'TOWER', jp: '塔', accent: '#6366F1' },
  { numeral: 'XVII', name: 'STAR', jp: '星', accent: '#38BDF8' },
  { numeral: 'XVIII', name: 'MOON', jp: '月', accent: '#00E5FF' },
  { numeral: 'XIX', name: 'SUN', jp: '太陽', accent: '#FBBF24' },
  { numeral: 'XX', name: 'JUDGEMENT', jp: '審判', accent: '#00C8FF' },
  { numeral: 'XXI', name: 'THE WORLD', jp: '世界', accent: '#7DD3FC' },
];

export function getArcana(index) {
  const safe = Math.abs(Number(index) || 0) % MAJOR_ARCANA.length;
  return MAJOR_ARCANA[safe];
}

export function getMoonPhaseInfo(date = new Date()) {
  // Approximate synodic moon phase calculation (authentic Persona 3 HUD touch!)
  const synodic = 29.53058867;
  const knownNewMoon = new Date('2024-01-11T11:57:00Z').getTime();
  const diffDays = (date.getTime() - knownNewMoon) / 86400000;
  const age = ((diffDays % synodic) + synodic) % synodic;
  const ratio = age / synodic;
  const daysToFull = Math.round(((14.765 - age + synodic) % synodic));

  let label = 'HALF';
  if (ratio < 0.06 || ratio > 0.94) label = 'NEW';
  else if (ratio < 0.22) label = 'WAXING';
  else if (ratio < 0.28) label = 'HALF';
  else if (ratio < 0.46) label = 'GIBBOUS';
  else if (ratio < 0.54) label = 'FULL';
  else if (ratio < 0.72) label = 'WANING';
  else if (ratio < 0.78) label = 'HALF';
  else label = 'CRESCENT';

  return {
    label,
    daysToFull,
    age: Math.round(age),
    isFull: label === 'FULL',
  };
}
