'use strict';

// npm run demo: seats 400 guests, then handles a late RSVP, and prints what happened.
const { solve, applyRsvp } = require('../src/solver');
const { makeVenue } = require('../src/venue');
const { generateSampleGuests } = require('../src/sample');

const venue = makeVenue();
const guests = generateSampleGuests({ count: 380 });

console.time('solve 380 guests');
const plan = solve(venue, guests);
console.timeEnd('solve 380 guests');
console.log('Metrics:', plan.metrics);
console.log('Hard-constraint violations:', plan.violations.length);

const late = [0, 1, 2, 3, 4].map((i) => ({ id: 'LATE' + i, name: 'Late guest ' + (i + 1), familyId: 'LATE', keepApart: [] }));
const out = applyRsvp(venue, guests, plan.assignments, { type: 'add', guests: late });
console.log('\nLate RSVP: family of 5 arrives');
console.log('  seated at:', Array.from(new Set(late.map((g) => out.assignments[g.id]))).join(', '));
console.log('  existing guests moved:', out.moved);
console.log('  violations:', out.violations.length, ' unseated:', out.unseated.length);

console.log('\nHall (guests per table, * = draught, A = accessible):');
const count = {};
for (const g of out.guestList) count[out.assignments[g.id]] = (count[out.assignments[g.id]] || 0) + 1;
for (let r = 0; r < venue.rows; r++) {
  console.log(
    venue.tables
      .filter((t) => t.row === r)
      .map((t) => String(count[t.id] || 0).padStart(2) + (t.draught ? '*' : ' ') + (t.accessible ? 'A' : ' '))
      .join(' ')
  );
}
