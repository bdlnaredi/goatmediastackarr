'use strict';
// Festival rows on Home: around Diwali, Holi, Navratri, Eid, Christmas, New Year and the national days, a row of
// fitting movies from the library and some to ask for. Festivals on the Hindu and Islamic calendars move each year:
// their dates are listed (from India's holiday list and the panchang); Eid can still move by a day with the moon.
// Each festival's movies are found by TMDB keywords.

const D = s => new Date(s + 'T00:00:00');
const FESTIVALS = [
  { id: 'diwali', name: 'Diwali', emoji: '🪔', before: 10, after: 2, keywords: ['diwali', 'deepavali', 'family reunion'], lang: 'hi',
    dates: ['2026-11-08', '2027-10-29', '2028-10-17', '2029-11-05', '2030-10-26'] },
  { id: 'holi', name: 'Holi', emoji: '🎨', before: 7, after: 1, keywords: ['holi', 'festival of colours'], lang: 'hi',
    dates: ['2027-03-22', '2028-03-10', '2029-03-01', '2030-03-20'] },
  { id: 'navratri', name: 'Navratri', emoji: '💃', before: 3, after: 9, keywords: ['navratri', 'garba', 'durga puja', 'dussehra'], lang: 'hi',
    dates: ['2027-09-30', '2028-09-19', '2029-10-08', '2030-09-28'] },
  { id: 'eid', name: 'Eid', emoji: '🌙', before: 5, after: 2, keywords: ['eid', 'ramadan'], lang: 'hi',
    dates: ['2027-03-10', '2028-02-27', '2029-02-14', '2030-02-04'] },
  { id: 'republic', name: 'Republic Day', emoji: '🇮🇳', before: 4, after: 1, keywords: ['patriotism', 'indian army', 'freedom fighter'], lang: 'hi', fixed: '01-26' },
  { id: 'independence', name: 'Independence Day', emoji: '🇮🇳', before: 5, after: 1, keywords: ['patriotism', 'indian independence movement', 'freedom fighter'], lang: 'hi', fixed: '08-15' },
  { id: 'christmas', name: 'Christmas', emoji: '🎄', before: 12, after: 2, keywords: ['christmas', 'santa claus'], fixed: '12-25' },
  { id: 'newyear', name: 'New Year', emoji: '🎆', before: 4, after: 1, keywords: ["new year's eve"], fixed: '01-01' },
];

const DAY = 864e5;
/** The festival whose days are now (or null): its name, and how many days until it. */
function current(now = new Date(), list = FESTIVALS) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const hits = [];
  for (const f of list) {
    const days = f.fixed ? [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map(y => `${y}-${f.fixed}`) : f.dates;
    for (const s of days) {
      const at = D(s).getTime(), until = Math.round((at - t) / DAY);
      if (until <= f.before && until >= -f.after) hits.push({ ...f, date: s, until });
    }
  }
  // Two at once (New Year straight after Christmas): the nearer one.
  hits.sort((a, b) => Math.abs(a.until) - Math.abs(b.until));
  return hits[0] || null;
}
/** "Diwali is on Sunday" / "Happy Diwali" / "Diwali in 6 days" */
function line(f) {
  if (!f) return '';
  if (f.until === 0) return `Happy ${f.name}!`;
  if (f.until < 0) return `${f.name} movies`;
  if (f.until === 1) return `${f.name} is tomorrow`;
  return `${f.name} in ${f.until} days`;
}

module.exports = { FESTIVALS, current, line };
