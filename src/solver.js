'use strict';

const { mulberry32 } = require('./rng');
const { seatCost, MAX_WHEELCHAIRS_PER_TABLE } = require('./validate');

// Soft-constraint weights. Hard constraints (capacity, wheelchair access, keep-apart) are never traded off.
const W = {
  grandWarm: 8, // grandparents lose points on cold tables
  grandDraught: 60, // ...and lose a lot on draughty tables
  warm: 1, // everyone else mildly prefers warm tables (this is what makes warm tables contested)
  split: 10, // each extra table a family is spread over
};

class State {
  constructor(venue, guests) {
    this.venue = venue;
    this.tables = new Map(venue.tables.map((t) => [t.id, t]));
    this.guests = new Map(guests.map((g) => [g.id, g]));
    this.assign = new Map();
    this.used = new Map();
    this.members = new Map();
    this.wheel = new Map();
    for (const t of venue.tables) {
      this.used.set(t.id, 0);
      this.members.set(t.id, new Set());
      this.wheel.set(t.id, 0);
    }
    this.famTables = new Map();
    this.apart = new Map(guests.map((g) => [g.id, new Set()]));
    for (const g of guests) {
      for (const o of g.keepApart || []) {
        this.apart.get(g.id).add(o);
        if (this.apart.has(o)) this.apart.get(o).add(g.id);
      }
    }
  }

  canPlace(g, tid) {
    const t = this.tables.get(tid);
    if (this.used.get(tid) + seatCost(g) > t.capacity) return false;
    if (g.wheelchair && (!t.accessible || this.wheel.get(tid) >= MAX_WHEELCHAIRS_PER_TABLE)) return false;
    const bad = this.apart.get(g.id);
    for (const m of this.members.get(tid)) if (bad.has(m)) return false;
    return true;
  }

  add(g, tid) {
    this.assign.set(g.id, tid);
    this.used.set(tid, this.used.get(tid) + seatCost(g));
    this.members.get(tid).add(g.id);
    if (g.wheelchair) this.wheel.set(tid, this.wheel.get(tid) + 1);
    if (!this.famTables.has(g.familyId)) this.famTables.set(g.familyId, new Map());
    const m = this.famTables.get(g.familyId);
    m.set(tid, (m.get(tid) || 0) + 1);
  }

  remove(g) {
    const tid = this.assign.get(g.id);
    if (!tid) return;
    this.assign.delete(g.id);
    this.used.set(tid, this.used.get(tid) - seatCost(g));
    this.members.get(tid).delete(g.id);
    if (g.wheelchair) this.wheel.set(tid, this.wheel.get(tid) - 1);
    const m = this.famTables.get(g.familyId);
    const n = m.get(tid) - 1;
    if (n <= 0) m.delete(tid);
    else m.set(tid, n);
  }
}

function guestCost(state, g, tid) {
  const t = state.tables.get(tid);
  if (g.grandparent) return (1 - t.warmth) * W.grandWarm + (t.draught ? W.grandDraught : 0);
  return (1 - t.warmth) * W.warm;
}

function familyPenalty(state, familyId) {
  const m = state.famTables.get(familyId);
  return m && m.size > 1 ? (m.size - 1) * W.split : 0;
}

function localCost(state, guests) {
  let c = 0;
  const families = new Set();
  for (const g of guests) {
    const tid = state.assign.get(g.id);
    if (tid) c += guestCost(state, g, tid);
    families.add(g.familyId);
  }
  for (const f of families) c += familyPenalty(state, f);
  return c;
}

function priority(g) {
  return (g.wheelchair ? 1000 : 0) + (g.grandparent ? 500 : 0);
}

function bestTableFor(state, g, exclude, noDraught) {
  let best = null;
  let bestCost = Infinity;
  const fam = state.famTables.get(g.familyId);
  for (const t of state.venue.tables) {
    if (t.id === exclude || !state.canPlace(g, t.id)) continue;
    if (noDraught && t.draught) continue;
    let c = guestCost(state, g, t.id);
    if (fam && fam.size > 0 && !fam.has(t.id)) c += W.split;
    if (c < bestCost) {
      bestCost = c;
      best = t.id;
    }
  }
  return best;
}

/** Places a family together on the best single table if possible, otherwise splits it. Returns guests that could not be seated. */
function placeFamily(state, members) {
  let best = null;
  let bestCost = Infinity;
  const hasGrandparent = members.some((g) => g.grandparent);
  for (const t of state.venue.tables) {
    if (hasGrandparent && t.draught) continue; // never put a family's grandparent in the draught just to keep the family together
    const placed = [];
    let ok = true;
    for (const g of members) {
      if (state.canPlace(g, t.id)) {
        state.add(g, t.id);
        placed.push(g);
      } else {
        ok = false;
        break;
      }
    }
    if (ok) {
      const c = localCost(state, members);
      if (c < bestCost) {
        bestCost = c;
        best = t.id;
      }
    }
    placed.forEach((g) => state.remove(g));
  }
  if (best) {
    members.forEach((g) => state.add(g, best));
    return [];
  }
  const failed = [];
  for (const g of members.slice().sort((a, b) => priority(b) - priority(a))) {
    const tid = bestTableFor(state, g, null, g.grandparent);
    if (tid) state.add(g, tid);
    else failed.push(g);
  }
  return failed;
}

function movable(g) {
  return !g.wheelchair && !g.grandparent;
}

/** Seats a guest, moving one ordinary guest elsewhere if every suitable table is full. */
function placeWithRoom(state, g, allowDraught) {
  const avoid = !!g.grandparent && !allowDraught;
  const direct = bestTableFor(state, g, null, avoid);
  if (direct) {
    state.add(g, direct);
    return true;
  }
  const candidates = state.venue.tables
    .filter((t) => !(g.wheelchair && !t.accessible) && !(avoid && t.draught))
    .sort((a, b) => guestCost(state, g, a.id) - guestCost(state, g, b.id));
  for (const t of candidates) {
    for (const mid of Array.from(state.members.get(t.id))) {
      const m = state.guests.get(mid);
      if (!movable(m) || m.familyId === g.familyId) continue;
      state.remove(m);
      if (state.canPlace(g, t.id)) {
        const elsewhere = bestTableFor(state, m, t.id);
        if (elsewhere) {
          state.add(g, t.id);
          state.add(m, elsewhere);
          return true;
        }
      }
      state.add(m, t.id);
    }
  }
  // Last resort: a grandparent may take a draughty table rather than go unseated.
  return avoid ? placeWithRoom(state, g, true) : false;
}

/** Hill-climb with moves and swaps; only accepts changes that keep every hard constraint. */
function improve(state, guests, rng, iterations) {
  const tabs = state.venue.tables;
  for (let i = 0; i < iterations; i++) {
    const a = guests[Math.floor(rng() * guests.length)];
    const from = state.assign.get(a.id);
    if (!from) continue;
    if (rng() < 0.5) {
      const to = tabs[Math.floor(rng() * tabs.length)].id;
      if (to === from) continue;
      const before = localCost(state, [a]);
      state.remove(a);
      if (state.canPlace(a, to)) {
        state.add(a, to);
        if (localCost(state, [a]) < before - 1e-9) continue;
        state.remove(a);
      }
      state.add(a, from);
    } else {
      const b = guests[Math.floor(rng() * guests.length)];
      const tb = state.assign.get(b.id);
      if (!tb || tb === from) continue;
      const before = localCost(state, [a, b]);
      state.remove(a);
      state.remove(b);
      let done = false;
      if (state.canPlace(a, tb)) {
        state.add(a, tb);
        if (state.canPlace(b, from)) {
          state.add(b, from);
          if (localCost(state, [a, b]) < before - 1e-9) done = true;
          else state.remove(b);
        }
        if (!done) state.remove(a);
      }
      if (!done) {
        state.add(a, from);
        state.add(b, tb);
      }
    }
  }
}

function groupByFamily(guests) {
  const map = new Map();
  for (const g of guests) {
    if (!map.has(g.familyId)) map.set(g.familyId, []);
    map.get(g.familyId).push(g);
  }
  return Array.from(map.values());
}

function toResult(state, guests) {
  const assignments = {};
  for (const [gid, tid] of state.assign) assignments[gid] = tid;
  const unseated = guests.filter((g) => !state.assign.has(g.id)).map((g) => g.id);
  const violations = validatePlan(state.venue, guests, assignments);
  return { assignments, unseated, violations, violationCount: violations.length, metrics: summarize(state.venue, guests, assignments) };
}

function solve(venue, guests, opts = {}) {
  const seed = opts.seed == null ? 1 : opts.seed;
  const iterations = opts.iterations == null ? 40000 : opts.iterations;
  const rng = mulberry32(seed);
  const state = new State(venue, guests);
  const families = groupByFamily(guests).sort((a, b) => {
    const pa = Math.max(...a.map(priority));
    const pb = Math.max(...b.map(priority));
    return pb - pa || b.length - a.length;
  });
  const failed = [];
  for (const fam of families) failed.push(...placeFamily(state, fam));
  for (const g of failed) placeWithRoom(state, g);
  improve(state, guests, rng, iterations);
  return toResult(state, guests);
}

/** Independent checker: recomputes every hard-constraint violation from scratch. */
function validatePlan(venue, guests, assignments) {
  const violations = [];
  const tables = new Map(venue.tables.map((t) => [t.id, t]));
  const byTable = new Map(venue.tables.map((t) => [t.id, []]));
  for (const g of guests) {
    const tid = assignments[g.id];
    if (!tid || !tables.has(tid)) violations.push({ type: 'unseated', guestId: g.id });
    else byTable.get(tid).push(g);
  }
  for (const [tid, list] of byTable) {
    const t = tables.get(tid);
    const used = list.reduce((n, g) => n + seatCost(g), 0);
    if (used > t.capacity) violations.push({ type: 'capacity', tableId: tid, used, capacity: t.capacity });
    const chairs = list.filter((g) => g.wheelchair);
    for (const g of chairs) if (!t.accessible) violations.push({ type: 'wheelchair', guestId: g.id, tableId: tid });
    if (t.accessible && chairs.length > MAX_WHEELCHAIRS_PER_TABLE) violations.push({ type: 'wheelchair', tableId: tid, count: chairs.length });
    const ids = new Set(list.map((g) => g.id));
    for (const g of list) {
      for (const o of g.keepApart || []) {
        if (ids.has(o) && g.id < o) violations.push({ type: 'keepApart', guests: [g.id, o], tableId: tid });
      }
    }
  }
  return violations;
}

function summarize(venue, guests, assignments) {
  const tables = new Map(venue.tables.map((t) => [t.id, t]));
  const grands = guests.filter((g) => g.grandparent && assignments[g.id]);
  const draughty = grands.filter((g) => tables.get(assignments[g.id]).draught).length;
  const warmAvg = grands.length ? grands.reduce((n, g) => n + tables.get(assignments[g.id]).warmth, 0) / grands.length : 0;
  const famTables = new Map();
  for (const g of guests) {
    if (!assignments[g.id]) continue;
    if (!famTables.has(g.familyId)) famTables.set(g.familyId, new Set());
    famTables.get(g.familyId).add(assignments[g.id]);
  }
  let split = 0;
  for (const s of famTables.values()) if (s.size > 1) split++;
  return {
    guests: guests.length,
    seated: guests.filter((g) => assignments[g.id]).length,
    grandparents: grands.length,
    grandparentsInDraught: draughty,
    grandparentWarmth: Math.round(warmAvg * 100) / 100,
    wheelchairUsers: guests.filter((g) => g.wheelchair).length,
    familiesSplit: split,
    families: famTables.size,
  };
}

function stateFromAssignments(venue, guests, assignments) {
  const state = new State(venue, guests);
  for (const g of guests) {
    const tid = assignments[g.id];
    if (tid && state.tables.has(tid)) state.add(g, tid);
  }
  return state;
}

/** Fixes hard-constraint violations in an existing plan with as few moves as possible. */
function repair(venue, guests, assignments) {
  const state = stateFromAssignments(venue, guests, assignments);
  const toMove = new Map();
  for (const v of validatePlan(venue, guests, assignments)) {
    if (v.type === 'keepApart') {
      const pick = v.guests.map((id) => state.guests.get(id)).sort((a, b) => priority(a) - priority(b) || (a.id < b.id ? 1 : -1))[0];
      toMove.set(pick.id, pick);
    } else if (v.type === 'wheelchair' && v.guestId) {
      toMove.set(v.guestId, state.guests.get(v.guestId));
    } else if (v.type === 'capacity') {
      const list = Array.from(state.members.get(v.tableId)).map((id) => state.guests.get(id)).sort((a, b) => priority(a) - priority(b));
      let over = v.used - v.capacity;
      for (const g of list) {
        if (over <= 0) break;
        toMove.set(g.id, g);
        over -= seatCost(g);
      }
    }
  }
  for (const g of toMove.values()) state.remove(g);
  for (const g of guests) if (!state.assign.has(g.id)) placeWithRoom(state, g);
  return toResult(state, guests);
}

/**
 * Handles a last-minute RSVP without reshuffling the hall.
 * event: { type: 'add', guests: [...] } or { type: 'decline', guestIds: [...] }
 * Returns the new guest list, new plan, and how many already-seated guests had to move.
 */
function applyRsvp(venue, guests, assignments, event) {
  let nextGuests = guests;
  let nextAssign = Object.assign({}, assignments);
  let newcomers = [];
  if (event.type === 'decline') {
    const gone = new Set(event.guestIds || []);
    nextGuests = guests.filter((g) => !gone.has(g.id));
    for (const id of gone) delete nextAssign[id];
  } else if (event.type === 'add') {
    const known = new Set(guests.map((g) => g.id));
    newcomers = (event.guests || []).filter((g) => !known.has(g.id));
    nextGuests = guests.concat(newcomers);
  } else {
    throw new Error('unknown RSVP event type: ' + event.type);
  }

  const state = stateFromAssignments(venue, nextGuests, nextAssign);
  const failed = [];
  for (const fam of groupByFamily(newcomers)) failed.push(...placeFamily(state, fam));
  for (const g of failed) placeWithRoom(state, g);

  const result = toResult(state, nextGuests);
  const moved = guests.filter((g) => nextAssign[g.id] && result.assignments[g.id] && result.assignments[g.id] !== nextAssign[g.id]).length;
  return Object.assign(result, { guestList: nextGuests, moved });
}

module.exports = { solve, repair, applyRsvp, validatePlan, summarize, W };
