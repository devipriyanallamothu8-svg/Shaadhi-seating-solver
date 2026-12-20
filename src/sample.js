'use strict';

const { mulberry32 } = require('./rng');

const SURNAMES = ['Sharma', 'Reddy', 'Nair', 'Iyer', 'Gupta', 'Rao', 'Menon', 'Kapoor', 'Verma', 'Pillai', 'Shah', 'Singh', 'Das', 'Naidu', 'Joshi'];
const FIRST = ['Aarav', 'Meera', 'Ishaan', 'Kabir', 'Ananya', 'Divya', 'Tara', 'Rohit', 'Neha', 'Vikram', 'Pooja', 'Arjun', 'Kavya', 'Rahul', 'Sneha', 'Karan', 'Isha', 'Dev', 'Riya', 'Nikhil'];

/**
 * Deterministic sample guest list.
 * Includes the two uncles who must never share a table, grandparents, and wheelchair users.
 */
function generateSampleGuests({ count = 400, seed = 7 } = {}) {
  const rng = mulberry32(seed);
  const guests = [];
  let gid = 1;
  const add = (familyId, name, extra) => {
    const g = Object.assign({ id: 'G' + String(gid++).padStart(3, '0'), name, familyId, keepApart: [] }, extra);
    guests.push(g);
    return g;
  };

  // The two uncles, each with their own family.
  const ramesh = add('F-ramesh', 'Uncle Ramesh Sharma', {});
  add('F-ramesh', 'Aunt Lata Sharma', {});
  add('F-ramesh', 'Rohan Sharma', {});
  const suresh = add('F-suresh', 'Uncle Suresh Sharma', {});
  add('F-suresh', 'Aunt Mala Sharma', {});
  add('F-suresh', 'Sia Sharma', {});
  ramesh.keepApart.push(suresh.id);
  suresh.keepApart.push(ramesh.id);

  let family = 1;
  let grandparentCount = 0;
  while (guests.length < count) {
    const size = Math.min(2 + Math.floor(rng() * 5), count - guests.length);
    const surname = SURNAMES[Math.floor(rng() * SURNAMES.length)];
    const familyId = 'F' + String(family++).padStart(3, '0');
    const withGrandparents = size >= 3 && rng() < 0.28;
    for (let i = 0; i < size; i++) {
      const first = FIRST[Math.floor(rng() * FIRST.length)];
      const isGrand = withGrandparents && i < 2;
      const extra = {};
      if (isGrand) {
        extra.grandparent = true;
        grandparentCount++;
        if (grandparentCount % 6 === 0) extra.wheelchair = true;
      }
      add(familyId, (isGrand ? (i === 0 ? 'Dada ' : 'Dadi ') : '') + first + ' ' + surname, extra);
    }
  }
  return guests;
}

module.exports = { generateSampleGuests };
