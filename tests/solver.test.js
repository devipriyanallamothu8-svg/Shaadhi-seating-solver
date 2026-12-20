'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { solve, repair, validatePlan } = require('../src/solver');
const { makeVenue } = require('../src/venue');
const { generateSampleGuests } = require('../src/sample');

const venue = makeVenue();
const guests = generateSampleGuests({ count: 400 });
const plan = solve(venue, guests);
const tableOf = (id) => plan.assignments[id];
const table = (id) => venue.tables.find((t) => t.id === id);

test('sample data has what the problem statement asks for', () => {
  assert.equal(guests.length, 400);
  assert.ok(guests.filter((g) => g.grandparent).length >= 10);
  assert.ok(guests.filter((g) => g.wheelchair).length >= 2);
  assert.ok(guests.some((g) => g.name.startsWith('Uncle Ramesh')));
  assert.ok(guests.some((g) => g.name.startsWith('Uncle Suresh')));
});

test('all 400 guests are seated with no hard-constraint violations', () => {
  assert.equal(plan.unseated.length, 0);
  assert.deepEqual(plan.violations, []);
  assert.equal(Object.keys(plan.assignments).length, 400);
});

test('independent checker agrees there are no violations', () => {
  assert.deepEqual(validatePlan(venue, guests, plan.assignments), []);
});

test('no grandparent sits at a draughty table', () => {
  const grands = guests.filter((g) => g.grandparent);
  assert.equal(grands.filter((g) => table(tableOf(g.id)).draught).length, 0);
});

test('grandparents get warmer tables than the hall average', () => {
  const avg = venue.tables.reduce((n, t) => n + t.warmth, 0) / venue.tables.length;
  assert.ok(plan.metrics.grandparentWarmth > avg, plan.metrics.grandparentWarmth + ' vs ' + avg);
});

test('wheelchair users are only at accessible tables, at most two per table', () => {
  const chairs = guests.filter((g) => g.wheelchair);
  const perTable = {};
  for (const g of chairs) {
    assert.ok(table(tableOf(g.id)).accessible, g.name + ' is not at an accessible table');
    perTable[tableOf(g.id)] = (perTable[tableOf(g.id)] || 0) + 1;
  }
  assert.ok(Object.values(perTable).every((n) => n <= 2));
});

test('no table is over capacity once wheelchairs count as two seats', () => {
  const used = {};
  for (const g of guests) used[tableOf(g.id)] = (used[tableOf(g.id)] || 0) + (g.wheelchair ? 2 : 1);
  for (const t of venue.tables) assert.ok((used[t.id] || 0) <= t.capacity, t.id + ' is over capacity');
});

test('the two uncles are at different tables', () => {
  const a = guests.find((g) => g.name.startsWith('Uncle Ramesh'));
  const b = guests.find((g) => g.name.startsWith('Uncle Suresh'));
  assert.notEqual(tableOf(a.id), tableOf(b.id));
});

test('most families stay together', () => {
  assert.ok(plan.metrics.familiesSplit / plan.metrics.families < 0.2, JSON.stringify(plan.metrics));
});

test('same seed gives the same plan', () => {
  const again = solve(venue, guests);
  assert.deepEqual(again.assignments, plan.assignments);
});

test('checker catches an injected keep-apart, wheelchair and capacity problem', () => {
  const a = guests.find((g) => g.name.startsWith('Uncle Ramesh'));
  const b = guests.find((g) => g.name.startsWith('Uncle Suresh'));
  const chair = guests.find((g) => g.wheelchair);
  const cold = venue.tables.find((t) => !t.accessible);
  const bad = Object.assign({}, plan.assignments, { [b.id]: tableOf(a.id), [chair.id]: cold.id });
  const types = new Set(validatePlan(venue, guests, bad).map((v) => v.type));
  assert.ok(types.has('keepApart'));
  assert.ok(types.has('wheelchair'));
  const crowd = Object.assign({}, plan.assignments);
  guests.slice(0, 12).forEach((g) => { crowd[g.id] = 'T20'; });
  assert.ok(validatePlan(venue, guests, crowd).some((v) => v.type === 'capacity'));
});

test('repair fixes an injected keep-apart violation', () => {
  const a = guests.find((g) => g.name.startsWith('Uncle Ramesh'));
  const b = guests.find((g) => g.name.startsWith('Uncle Suresh'));
  const bad = Object.assign({}, plan.assignments, { [b.id]: tableOf(a.id) });
  const fixed = repair(venue, guests, bad);
  assert.equal(fixed.violations.length, 0);
  assert.notEqual(fixed.assignments[a.id], fixed.assignments[b.id]);
});

test('works on a venue with almost no slack', () => {
  const tight = makeVenue({ tables: 51, seats: 8 });
  const p = solve(tight, guests);
  assert.equal(p.unseated.length, 0);
  assert.deepEqual(p.violations, []);
});
