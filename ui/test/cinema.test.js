// Cinema (ui/lib/cinema.js): reading the news sites' feeds, the amount a box-office headline gives, and which film
// a headline is about.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const C = require('../lib/cinema');

const rss = `<?xml version="1.0"?><rss xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title><![CDATA[Monsoon Express Box Office Day 11: Crosses ₹312.4 Crore &amp; Counting]]></title><link>https://www.koimoi.com/box-office/monsoon-express-day-11/</link>
<pubDate>Sat, 26 Dec 2026 06:00:00 +0530</pubDate><media:content url="https://img.example/me.jpg" medium="image"/><description><![CDATA[<p>The film holds <b>strong</b>.</p>]]></description></item>
<item><title>No link here</title></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
<item><title>Paper Moons director talks</title><link>https://variety.com/2026/film/paper-moons/</link><enclosure url="https://img.example/pm.png" type="image/png"/></item>
</channel></rss>`;
const atom = `<feed><entry><title>Iron Orchard opens to $58M</title><link href="https://deadline.com/2026/12/iron-orchard/"/><updated>2026-12-26T01:00:00Z</updated><summary>Weekend.</summary></entry></feed>`;

test('feeds: titles, links (only http and https), pictures, dates, and box-office stories', () => {
  const l = C.parse(rss, { name: 'Koimoi', kind: 'bollywood', box: false });
  assert.equal(l.length, 2);
  assert.equal(l[0].title, 'Monsoon Express Box Office Day 11: Crosses ₹312.4 Crore & Counting');
  assert.equal(l[0].img, 'https://img.example/me.jpg'); assert.equal(l[0].summary, 'The film holds strong .'); assert.ok(l[0].box && l[0].at > 0);
  assert.equal(l[1].img, 'https://img.example/pm.png'); assert.ok(!l[1].box);
  const a = C.parse(atom, { name: 'Deadline', kind: 'hollywood', box: true });
  assert.equal(a[0].link, 'https://deadline.com/2026/12/iron-orchard/'); assert.ok(a[0].box);
});

test('the amount a headline gives', () => {
  assert.equal(C.amount('Crosses ₹312.4 Crore worldwide'), '₹312.4 crore');
  assert.equal(C.amount('Day 4: 38.6 cr net'), '₹38.6 crore');
  assert.equal(C.amount('Rs. 75 lakh on day one'), '₹75 lakh');
  assert.equal(C.amount('opens to $58M domestic'), '$58 million');
  assert.equal(C.amount('tops $1.2 billion'), '$1.2 billion');
  assert.equal(C.amount('Day 11 report'), '');
  assert.equal(C.amount('costs $5 to see'), '');
});

test('which film a headline is about: its whole title, as words', () => {
  assert.ok(C.names('Monsoon Express Box Office Day 11', 'Monsoon Express'));
  assert.ok(!C.names('Express delivery records', 'Monsoon Express'));
  assert.ok(!C.names('Wonderful weekend', 'Won'), 'titles under 4 letters are not matched');
  assert.ok(C.names("'Iron Orchard' opens", 'Iron Orchard'));
});
