'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateInput } = require('../src/validate');
const { makeVenue } = require('../src/venue');
const { generateSampleGuests } = require('../src/sample');

const venue = makeVenue();
const guests = generateSampleGuests({ count: 50 });

test('accepts the sample input', () => {
  assert.deepEqual(validateInput({ venue, guests }), []);
});

test('rejects missing venue or guests', () => {
  assert.ok(validateInput({}).length >= 2);
  assert.ok(validateInput(null).length >= 2);
});

test('rejects duplicate guest ids and unknown keep-apart ids', () => {
  const dup = guests.concat([Object.assign({}, guests[0])]);
  assert.ok(validateInput({ venue, guests: dup }).some((e) => /duplicate guest/.test(e)));
  const bad = guests.map((g, i) => (i === 0 ? Object.assign({}, g, { keepApart: ['NOPE'] }) : g));
  assert.ok(validateInput({ venue, guests: bad }).some((e) => /unknown guest/.test(e)));
});

test('rejects a guest list larger than the venue', () => {
  const small = makeVenue({ tables: 2, seats: 8 });
  assert.ok(validateInput({ venue: small, guests }).some((e) => /seats/.test(e)));
});

test('rejects wheelchair users when no table is accessible', () => {
  const noAccess = { tables: venue.tables.map((t) => Object.assign({}, t, { accessible: false })) };
  const chair = guests.map((g, i) => (i === 0 ? Object.assign({}, g, { wheelchair: true }) : g));
  assert.ok(validateInput({ venue: noAccess, guests: chair }).some((e) => /accessible/.test(e)));
});

test('rejects bad table capacity and duplicate table ids', () => {
  const t = [{ id: 'A', capacity: 0 }, { id: 'A', capacity: 8 }];
  const errs = validateInput({ venue: { tables: t }, guests });
  assert.ok(errs.some((e) => /capacity/.test(e)));
  assert.ok(errs.some((e) => /duplicate table/.test(e)));
});
