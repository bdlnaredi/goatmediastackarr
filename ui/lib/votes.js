'use strict';
// Family voting: everyone can see what the others asked for and say "I want this too". The person who asked counts
// as the first vote, so a request wanted by three people has two names in votes. What is most wanted is approved
// first (by itself at the number an admin sets) and its download goes to the front of the queue.

/** How many people want it: who asked, and everyone who voted. */
const wantsOf = x => 1 + ((x && x.votes) || []).length;

/** Still open: waiting for an admin, or approved and not in the library yet. */
const isOpen = x => !!x && !x.episode && (x.status === 'pending' || (x.status === 'approved' && !['available', 'declined'].includes(x.stage || x.status)));

/** Gives or takes back one person's vote. Asking for it yourself already counts, so that changes nothing. */
function toggle(x, uid) {
  if (!x || !uid || x.uid === uid) return false;
  const v = x.votes || (x.votes = []), i = v.indexOf(uid);
  if (i >= 0) v.splice(i, 1); else v.push(uid);
  return i < 0;
}

/** Someone asking for a title that is already asked for (and still open) votes for that request instead. */
function joinOpen(list, b, uid) {
  if (!b || !['movie', 'tv'].includes(b.mediaType) || !(+b.mediaId > 0)) return null;
  const x = (list || []).find(r => isOpen(r) && r.mediaType === b.mediaType && +r.mediaId === +b.mediaId);
  if (!x) return null;
  if (x.uid !== uid && !(x.votes || []).includes(uid)) (x.votes || (x.votes = [])).push(uid);
  return x;
}

/** Most wanted first, then oldest first (it has waited longest). */
const rank = l => [...l].sort((a, b) => wantsOf(b) - wantsOf(a) || a.at - b.at);

/** Whether enough people want a waiting request for it to be approved by itself (0 or less: never). */
const autoApproves = (x, n) => !!x && x.status === 'pending' && +n > 1 && wantsOf(x) >= +n;

/** What one person sees of a request: their own fully, someone else's without who asked (only how many). */
function view(x, me, admin) {
  const mine = x.uid === me.id, wants = wantsOf(x), voted = mine || (x.votes || []).includes(me.id);
  if (admin || mine) return { ...x, stage: x.stage || x.status, wants, voted, mine };
  return { id: x.id, mediaType: x.mediaType, mediaId: x.mediaId, title: x.title, year: x.year, poster: x.poster, status: x.status,
    stage: x.stage || x.status, progress: x.progress, seasons: x.seasons, at: x.at, wants, voted, mine: false, others: true };
}

module.exports = { wantsOf, isOpen, toggle, joinOpen, rank, autoApproves, view };
