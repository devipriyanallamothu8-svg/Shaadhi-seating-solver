'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { solve, applyRsvp } = require('../src/solver');
const { makeVenue } = require('../src/venue');
const { generateSampleGuests } = require('../src/sample');

const venue = makeVenue();
const guests = generateSampleGuests({ count: 380 });
const plan = solve(venue, guests);

function family(prefix, n, extra) {
  return Array.from({ length: n }, (_, i) => Object.assign({ id: prefix + i, name: prefix + ' guest ' + i, familyId: prefix, keepApart: [] }, extra && extra[i]));
}

test('a late family of five is seated without moving anyone already seated', () => {
  const out = applyRsvp(venue, guests, plan.assignments, { type: 'add', guests: family('LATE', 5) });
  assert.equal(out.unseated.length, 0);
  assert.equal(out.violations.length, 0);
  assert.equal(out.moved, 0);
  assert.equal(out.guestList.length, 385);
});

test('the late family stays together when a table has room', () => {
  const out = applyRsvp(venue, guests, plan.assignments, { type: 'add', guests: family('LATE', 4) });
  const tables = new Set(out.guestList.filter((g) => g.familyId === 'LATE').map((g) => out.assignments[g.id]));
  assert.equal(tables.size, 1);
});

test('a late wheelchair user lands on an accessible table', () => {
  const out = applyRsvp(venue, guests, plan.assignments, { type: 'add', guests: family('CHAIR', 2, [{ grandparent: true, wheelchair: true }]) });
  const g = out.guestList.find((x) => x.id === 'CHAIR0');
  assert.ok(venue.tables.find((t) => t.id === out.assignments[g.id]).accessible);
  assert.equal(out.violations.length, 0);
});

test('a late grandparent is not put at a draughty table', () => {
  const out = applyRsvp(venue, guests, plan.assignments, { type: 'add', guests: family('GP', 3, [{ grandparent: true }]) });
  const t = venue.tables.find((x) => x.id === out.assignments.GP0);
  assert.equal(t.draught, false);
});

test('when the hall is nearly full, an ordinary guest is moved to make room and nothing breaks', () => {
  const full = generateSampleGuests({ count: 405 }); // needs 412 of the hall's 416 seats once wheelchairs count double
  const p = solve(venue, full);
  const out = applyRsvp(venue, full, p.assignments, { type: 'add', guests: family('SQUEEZE', 3) });
  assert.equal(out.violations.length, 0);
  assert.equal(out.unseated.length, 0);
});

test('a decline frees the seats', () => {
  const gone = guests.slice(10, 14).map((g) => g.id);
  const out = applyRsvp(venue, guests, plan.assignments, { type: 'decline', guestIds: gone });
  assert.equal(out.guestList.length, 376);
  for (const id of gone) assert.equal(out.assignments[id], undefined);
  assert.equal(out.violations.length, 0);
  assert.equal(out.moved, 0);
});

test('unknown RSVP type throws', () => {
  assert.throws(() => applyRsvp(venue, guests, plan.assignments, { type: 'swap' }), /unknown RSVP/);
});
