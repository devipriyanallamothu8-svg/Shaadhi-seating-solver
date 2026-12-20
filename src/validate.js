'use strict';

const MAX_WHEELCHAIRS_PER_TABLE = 2;

function seatCost(guest) {
  // A wheelchair user needs the space of two seats.
  return guest.wheelchair ? 2 : 1;
}

/** Validates the venue and guest list before any solving. Returns an array of error strings. */
function validateInput(input) {
  const errors = [];
  const venue = input && input.venue;
  const guests = input && input.guests;

  if (!venue || !Array.isArray(venue.tables) || venue.tables.length === 0) {
    errors.push('venue.tables must be a non-empty array');
  }
  if (!Array.isArray(guests) || guests.length === 0) {
    errors.push('guests must be a non-empty array');
  }
  if (errors.length) return errors;

  const tableIds = new Set();
  for (const t of venue.tables) {
    if (!t.id || typeof t.id !== 'string') errors.push('every table needs a string id');
    else if (tableIds.has(t.id)) errors.push('duplicate table id ' + t.id);
    else tableIds.add(t.id);
    if (!Number.isInteger(t.capacity) || t.capacity <= 0) errors.push('table ' + t.id + ' needs a positive integer capacity');
  }

  const guestIds = new Set();
  for (const g of guests) {
    if (!g.id || typeof g.id !== 'string') errors.push('every guest needs a string id');
    else if (guestIds.has(g.id)) errors.push('duplicate guest id ' + g.id);
    else guestIds.add(g.id);
    if (!g.name || typeof g.name !== 'string') errors.push('guest ' + g.id + ' needs a name');
    if (!g.familyId) errors.push('guest ' + g.id + ' needs a familyId');
  }
  for (const g of guests) {
    for (const other of g.keepApart || []) {
      if (!guestIds.has(other)) errors.push('guest ' + g.id + ' keepApart refers to unknown guest ' + other);
      if (other === g.id) errors.push('guest ' + g.id + ' cannot be kept apart from themselves');
    }
  }

  const demand = guests.reduce((n, g) => n + seatCost(g), 0);
  const supply = venue.tables.reduce((n, t) => n + (t.capacity || 0), 0);
  if (demand > supply) errors.push('guests need ' + demand + ' seats but the venue has ' + supply);

  const wheelchairs = guests.filter((g) => g.wheelchair).length;
  const accessibleTables = venue.tables.filter((t) => t.accessible).length;
  if (wheelchairs > 0 && accessibleTables * MAX_WHEELCHAIRS_PER_TABLE < wheelchairs) {
    errors.push('not enough accessible tables for ' + wheelchairs + ' wheelchair users');
  }
  return errors;
}

module.exports = { validateInput, seatCost, MAX_WHEELCHAIRS_PER_TABLE };
