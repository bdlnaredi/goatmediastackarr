'use strict';
// Bedtime for a profile (usually a kids profile): hours when nothing plays. "21:00" to "07:00" runs overnight; with
// school nights only, just the nights before a school day count (Sunday to Thursday evenings, and the mornings after).
// The time is the server's (the container's TZ).

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const mins = s => { const m = HM.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };

/** The saved setting, cleaned: { from, to, school } or null when off or not valid. */
function clean(b) {
  if (!b || b.on === false) return null;
  const from = String(b.from || ''), to = String(b.to || '');
  if (mins(from) == null || mins(to) == null || from === to) return null;
  return { from, to, school: !!b.school };
}

/** Whether it is bedtime at [d]. */
function isNow(bt, d = new Date()) {
  const c = clean(bt); if (!c) return false;
  const f = mins(c.from), t = mins(c.to), n = d.getHours() * 60 + d.getMinutes(), day = d.getDay();
  // The evening it started on: today, or yesterday for the early-morning part of an overnight bedtime.
  let inside, started = day;
  if (f < t) inside = n >= f && n < t;
  else if (n >= f) inside = true;
  else { inside = n < t; started = (day + 6) % 7; }
  if (!inside) return false;
  return !c.school || started <= 4;   // Sunday (0) to Thursday (4) evenings
}

/** "until 07:00", for messages. */
const until = bt => { const c = clean(bt); return c ? 'until ' + c.to : ''; };

module.exports = { clean, isNow, until };
