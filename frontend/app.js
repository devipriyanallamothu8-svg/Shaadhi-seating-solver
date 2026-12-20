(function () {
'use strict';
var S = window.SeatingSolver, API = window.SEATING_API_URL || '';
var $ = function (i) { return document.getElementById(i); };
var cv = $('c'), cx = cv.getContext('2d');
var venue = S.makeVenue(), CELL = 110, TOP = 110;
var W = venue.cols * CELL + 10, H = TOP + venue.rows * CELL + 110, STY = TOP + venue.rows * CELL + 52;
var DOORX = W / 2;
var playing = false, musT = null, songEl = null, songUrl = window.SEATING_SONG_URL || '', musBar = 0, demoT = null, couple = null, parts = [], selM = null, drag = null, dragged = false, ac = null, muted = false, lastS = 0, lastTick = 0, findT = null, rsig = '', manual = false, selG = null, selH = null, hpSig = '', guests, plan, planId, agents, helpers, queue, occ, running, paused, speed, famN, selected, last, tableOf, logN;

function T(id) { return venue.tables.filter(function (t) { return t.id === id; })[0]; }
function ctr(t) { return { x: 65 + t.col * CELL, y: TOP + 55 + t.row * CELL }; }
function say(t, c) { var m = $('msg'); m.textContent = t; m.className = c || ''; }
function log(t) { var u = $('log'), li = document.createElement('li'); li.textContent = t; u.insertBefore(li, u.firstChild); while (u.children.length > 60) u.removeChild(u.lastChild); }
function post(p, b) { return fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'request failed'); return j; }); }); }

function init() {
  guests = S.generateSampleGuests({ count: 400 }); plan = null; planId = null; agents = {}; queue = []; occ = {}; tableOf = {};
  venue.tables.forEach(function (t) { occ[t.id] = []; for (var i = 0; i < t.capacity; i++) occ[t.id].push(null); });
  helpers = []; for (var i = 0; i < 6; i++) helpers.push({ id: i, x: DOORX - 75 + i * 30, y: 40, hx: DOORX - 75 + i * 30, hy: 40, job: null, q: [], path: [] });
  running = false; paused = false; speed = 2; famN = 1; selected = null; selG = null; selH = null; findT = null; if ($('find')) $('find').value = ''; last = 0;
  couple = { pk: { x: DOORX, y: -90 }, st: 'hidden', b: { x: DOORX - 14, y: -24 }, g: { x: DOORX + 14, y: -24 } }; parts = []; $('couple').disabled = true; $('dance').disabled = true; $('stress').disabled = true; $('cmp').innerHTML = ''; if (demoT) { clearInterval(demoT); demoT = null; } if (playing) music(false); $('dance').textContent = '💃 Dance';
  $('log').innerHTML = ''; $('start').disabled = false; $('pause').disabled = true; $('late').disabled = true; $('leave').disabled = true;
  say('Hall is ready. Press "Start reception" to solve the seating plan and open the doors.');
}

function allocSlot(tid, g) {
  var o = occ[tid], n = g.wheelchair ? 2 : 1;
  for (var k = 0; k + n <= o.length; k++) {
    var free = true; for (var j = 0; j < n; j++) if (o[k + j]) free = false;
    if (free) { for (j = 0; j < n; j++) o[k + j] = g.id; return k; }
  }
  return -1;
}
function freeSlot(tid, gid) { occ[tid] = occ[tid].map(function (v) { return v === gid ? null : v; }); }
function seatPos(tid, g, k) {
  var c = ctr(T(tid)), n = g.wheelchair ? 2 : 1, a = ((k + (n - 1) / 2) / 8) * Math.PI * 2 - Math.PI / 2;
  return { x: c.x + Math.cos(a) * 34, y: c.y + Math.sin(a) * 34 };
}
function route(from, tid, to) {
  var t = T(tid), gx = 5 + t.col * CELL, aisle = TOP - 20, pts = [];
  if (from.y < aisle + 5) { pts.push({ x: from.x, y: aisle }); }
  pts.push({ x: gx, y: from.y < aisle + 5 ? aisle : from.y }, { x: gx, y: to.y }, to);
  return pts;
}
function color(fid) { var h = 0; for (var i = 0; i < fid.length; i++) h = (h * 31 + fid.charCodeAt(i)) % 360; return 'hsl(' + h + ',62%,52%)'; }

function planFor(gs, evt) {
  if (API && planId && evt) return post('/plans/' + encodeURIComponent(planId) + '/rsvp', { rsvp: evt }).then(function (o) { return { plan: o.plan, guests: o.guests, moved: o.moved }; });
  if (API && !evt) return post('/plans', { venue: venue, guests: gs }).then(function (o) { planId = o.saved && o.saved.planId; return { plan: o.plan, guests: gs, moved: 0 }; });
  return Promise.resolve(evt ? (function () { var o = S.applyRsvp(venue, guests, plan.assignments, evt); return { plan: o, guests: o.guestList, moved: o.moved }; })() : { plan: S.solve(venue, gs), guests: gs, moved: 0 });
}

function enqueue(list) {
  var fams = {}; list.forEach(function (g) { (fams[g.familyId] = fams[g.familyId] || []).push(g); });
  Object.keys(fams).forEach(function (f) { fams[f].forEach(function (g) { queue.push(g); }); });
}

function reconcile(movedNote) {
  var moved = 0;
  guests.forEach(function (g) {
    var a = agents[g.id], tid = plan.assignments[g.id];
    if (!a || a.leaving || !tid || a.tid === tid) return;
    if (a.tid) freeSlot(a.tid, g.id);
    var k = allocSlot(tid, g); if (k < 0) return;
    a.tid = tid; a.slot = k; a.path = route(a, tid, seatPos(tid, g, k)); a.state = 'walk'; moved++;
  });
  return moved;
}

function start() {
  $('start').disabled = true; say('Solving the seating plan…');
  setTimeout(function () {
    planFor(guests, null).then(function (o) {
      plan = o.plan; cmp(); running = true; $('pause').disabled = false; $('late').disabled = false; $('leave').disabled = false; $('couple').disabled = false; $('dance').disabled = false; $('stress').disabled = false;
      enqueue(guests);
      log('Plan ready: ' + plan.metrics.seated + ' seated, ' + plan.violations.length + ' violations. Doors open.');
      say('Doors open. Helpers are guiding guests to their tables.', 'ok');
    }).catch(function (e) { say('Could not generate a plan: ' + e.message, 'bad'); $('start').disabled = false; });
  }, 30);
}

function spawn(g) {
  var a = { g: g, x: DOORX + (Math.random() - .5) * 60, y: -10, tid: null, slot: -1, state: 'wait', path: [], helper: null };
  var used = {}; Object.keys(agents).forEach(function (k) { if (agents[k].spot) used[agents[k].spot.i] = 1; });
  for (var i = 0; used[i]; i++);
  a.spot = { i: i, x: DOORX - 105 + (i % 4) * 70, y: 56 + Math.floor(i / 4 % 2) * 30 };
  agents[g.id] = a; return a;
}

function step(dt) {
  // admit guests from the door queue, 2 at a time
  var waiting = Object.keys(agents).filter(function (k) { return agents[k].state === 'wait'; }).length;
  while (queue.length && waiting < 8) { var g = queue.shift(); spawn(g); waiting++; }
  // helpers pick up waiting guests (wheelchair users first)
  var wl = Object.keys(agents).map(function (k) { return agents[k]; }).filter(function (a) { return a.state === 'wait' && !a.helper; })
    .sort(function (a, b) { return (b.g.wheelchair ? 1 : 0) - (a.g.wheelchair ? 1 : 0); });
  helpers.forEach(function (h) {
    if (manual || h.job || !wl.length) return;
    var a = wl.shift(); if (!pickup(h, a)) wl.push(a);
  });
  var sp = 120 * speed * dt;
  if (couple.st === 'walk') { var pk = couple.pk, d1 = go(pk, { x: DOORX, y: STY - 85 }, sp * 0.4); couple.b.x = pk.x - 7; couple.b.y = pk.y - 4; couple.g.x = pk.x + 7; couple.g.y = pk.y - 4; if (d1) { couple.b = { x: DOORX - 14, y: STY - 4 }; couple.g = { x: DOORX + 14, y: STY - 4 }; couple.st = 'stage'; burst(DOORX, STY - 30, 90); if (!playing) { snd(880, .5, .1); snd(1175, .6, .1, 'sine', .15); } log('The bride and groom reach the mandap. Everyone cheers!'); say('The couple has arrived on stage.', 'ok'); } }
  Object.keys(agents).forEach(function (k) { var w = agents[k]; if (w.state === 'wait' && !w.helper && w.spot) go(w, w.spot, sp * 0.8); });
  helpers.forEach(function (h) {
    var a = h.job;
    if (!a) { if (h.q.length) { var nx = h.q.shift(); if (!pickup(h, nx)) nx.helper = null; } go(h, { x: h.hx, y: h.hy }, sp * 1.2); return; }
    if (h.phase === 'fetch') { if (go(h, h.path[0], sp)) { h.phase = 'lead'; a.state = 'walk'; a.path = route(a, a.tid, seatPos(a.tid, a.g, a.slot)); log(h.id + 1 > 0 ? 'Helper ' + (h.id + 1) + ' guides ' + a.g.name + ' to ' + a.tid + (a.g.wheelchair ? ' (wheelchair)' : '') : ''); } return; }
    if (a.state === 'seated') { h.job = null; a.helper = null; return; }
    var p = a.path[0]; if (p) go(h, { x: p.x - 14, y: p.y - 14 }, sp * 1.0);
  });
  Object.keys(agents).forEach(function (k) {
    var a = agents[k];
    if (a.state === 'walk' || a.state === 'leave') {
      var p = a.path[0];
      if (!p) { if (a.state === 'walk') { a.state = 'seated'; } else { delete agents[k]; } return; }
      var slow = a.g.wheelchair || a.g.grandparent ? 0.7 : 1;
      if (go(a, p, sp * slow)) a.path.shift();
      if (!a.path.length) { if (a.state === 'walk') a.state = 'seated'; else delete agents[k]; }
    }
  });
}
function snd(f, d, v, type, when) {
  if (muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + (when || 0);
    o.type = type || 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
    g.gain.setValueAtTime(v || 0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.start(t); o.stop(t + d);
  } catch (e) {}
}
function reject(m) { say(m, 'bad'); log('Blocked: ' + m); snd(160, .25, .1, 'sawtooth'); }
function tryMove(a, t) {
  var g = a.g, from = a.tid;
  if (t.id === from) { say(g.name + ' is already at ' + from + '.'); return; }
  if (g.grandparent && t.draught) { reject(g.name + ' is a grandparent and ' + t.id + ' is in the draught.'); return; }
  var asg = Object.assign({}, plan.assignments); asg[g.id] = t.id;
  var why = null;
  S.validatePlan(venue, guests, asg).forEach(function (x) {
    if (!why && x.tableId === t.id) why = x.type === 'capacity' ? t.id + ' is full.' : x.type === 'wheelchair' ? t.id + ' cannot seat this wheelchair user (accessible tables only, max 2).' : g.name + ' cannot sit with the guest they are kept apart from.';
  });
  if (why) { reject(why); return; }
  var n = g.wheelchair ? 2 : 1, old = a.slot;
  freeSlot(from, g.id);
  var k = allocSlot(t.id, g);
  if (k < 0) { for (var j = 0; j < n; j++) occ[from][old + j] = g.id; reject(t.id + ' has no room for ' + g.name + '.'); return; }
  plan.assignments = asg; plan.violations = S.validatePlan(venue, guests, asg); plan.metrics = S.summarize(venue, guests, asg);
  a.tid = t.id; a.slot = k; a.path = route(a, t.id, seatPos(t.id, g, k)); a.state = 'walk';
  log('You moved ' + g.name + ' from ' + from + ' to ' + t.id + '. All rules still hold.');
  say(g.name + ' moves to ' + t.id + '. Rules still satisfied.', 'ok'); snd(520, .1); snd(780, .14, .08, 'sine', .1);
}
function wpos(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / cv._scale, y: (e.clientY - r.top) / cv._scale }; }
function seatedAt(p) { var s = null; Object.keys(agents).forEach(function (k) { var a = agents[k]; if (a.state === 'seated' && Math.hypot(a.x - p.x, a.y - p.y) < 14) s = a; }); return s; }
function tableAt(p) { var b = null; venue.tables.forEach(function (t) { var c = ctr(t); if (Math.hypot(c.x - p.x, c.y - p.y) < 48) b = t; }); return b; }
cv.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse' || !plan) return; var p = wpos(e), s = seatedAt(p); dragged = false; drag = s ? { a: s, x: p.x, y: p.y, sx: p.x, sy: p.y } : null; });
cv.addEventListener('pointermove', function (e) { if (!drag) return; var p = wpos(e); drag.x = p.x; drag.y = p.y; if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 12) dragged = true; });
window.addEventListener('pointerup', function (e) { if (!drag) return; var d = drag; drag = null; if (!dragged) return; var t = tableAt(wpos(e)); if (t) tryMove(d.a, t); });
function pickup(h, a) {
  var tid = plan.assignments[a.g.id];
  if (!tid) { if (!a.warned) { a.warned = 1; log(a.g.name + ' has no seat, needs attention.'); } return false; }
  var k = allocSlot(tid, a.g); if (k < 0) return false;
  a.tid = tid; a.slot = k; a.helper = h; h.job = a; h.path = [{ x: a.x, y: a.y + 24 }]; h.phase = 'fetch'; return true;
}
window.assignTo = function (i) {
  var h = helpers[i], a = selG && agents[selG];
  if (!a || a.state !== 'wait' || a.helper) { say('Click a waiting guest at the door first.', 'bad'); return; }
  var list = [a];
  if ($('famall').checked) Object.keys(agents).forEach(function (k) { var b = agents[k]; if (b !== a && b.g.familyId === a.g.familyId && b.state === 'wait' && !b.helper) list.push(b); });
  list.forEach(function (b) { if (!h.job && !h.q.length && pickup(h, b)) return; b.helper = h; h.q.push(b); });
  log('You assigned ' + list.length + ' guest(s) to Helper ' + (i + 1) + '.');
  snd(660, .12); say('Helper ' + (i + 1) + ' will escort ' + a.g.name + (list.length > 1 ? ' and ' + (list.length - 1) + ' family member(s)' : '') + '.', 'ok');
  selG = null; selH = null;
};
var SK = ['#f5d0b0', '#e0a97c', '#c58a5c', '#8d5a3a'], HR = ['#2b1d14', '#4a2f1d', '#111', '#7a4a21'];
function hs(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function person(o) {
  cx.save(); cx.translate(o.x, o.y); cx.scale(1.35, 1.35);
  cx.fillStyle = 'rgba(0,0,0,.18)'; cx.beginPath(); cx.ellipse(0, 7, 6, 2.2, 0, 0, 7); cx.fill();
  var sw = o.walk ? Math.sin(performance.now() / 90 + o.x) * 3.5 : 0;
  if (o.chair) { cx.strokeStyle = '#444'; cx.lineWidth = 1.4; cx.beginPath(); cx.arc(0, 3, 5, 0, 7); cx.stroke(); cx.fillStyle = '#666'; cx.fillRect(-5, -1, 9, 2); }
  else if (!o.sit) { cx.strokeStyle = '#33283a'; cx.lineWidth = 2.2; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(-2, 0); cx.lineTo(-2 + sw, 7); cx.moveTo(2, 0); cx.lineTo(2 - sw, 7); cx.stroke(); }
  if (o.grand && !o.sit) { cx.strokeStyle = '#7a5a2a'; cx.lineWidth = 1.4; cx.beginPath(); cx.moveTo(7, -3); cx.lineTo(7, 7); cx.stroke(); }
  cx.fillStyle = o.shirt; cx.beginPath(); cx.rect(-4.5, -9, 9, 10); cx.fill();
  cx.fillStyle = o.skin; cx.beginPath(); cx.arc(0, -13, 4.6, 0, 7); cx.fill();
  cx.fillStyle = o.hair; cx.beginPath(); cx.arc(0, -14, 4.8, Math.PI, 0); cx.fill();
  if (o.crown) { cx.fillStyle = o.crown; cx.fillRect(-4, -19.5, 8, 3); }
  cx.fillStyle = '#222'; cx.fillRect(-2.3, -13, 1.2, 1.4); cx.fillRect(1.1, -13, 1.2, 1.4);
  cx.strokeStyle = '#8a3b3b'; cx.lineWidth = .8; cx.beginPath(); cx.arc(0, -11.4, 1.6, .1, Math.PI - .1); cx.stroke();
  if (o.helper) { cx.fillStyle = '#ffd24a'; cx.fillRect(-5.2, -19, 10.4, 2.2); cx.fillStyle = '#fff'; cx.font = '700 6px sans-serif'; cx.textAlign = 'center'; cx.fillText(o.label, 0, -3); }
  if (o.sel) { cx.strokeStyle = '#e0245e'; cx.lineWidth = 1.6; cx.beginPath(); cx.arc(0, -6, 13 + Math.sin(performance.now() / 150) * 1.5, 0, 7); cx.stroke(); }
  cx.restore();
}
function hp() {
  var sel = selG && agents[selG] ? agents[selG].g.name : '';
  var sig = (manual ? 'M' : 'A') + sel + helpers.map(function (h) { return (h.job ? h.job.g.id : '-') + h.q.length; }).join();
  if (sig === hpSig) return; hpSig = sig;
  $('hp').innerHTML = '<div style="font-size:13px;margin-bottom:4px">' + (sel ? 'Selected: <b>' + sel + '</b>. Press Assign on a helper.' : 'Click a waiting guest at the door (or a helper), then a helper (or guest). ' + (manual ? 'Manual mode.' : 'Auto mode: idle helpers also pick guests.')) + '</div>' +
    helpers.map(function (h, i) { return '<div class="hr"><span>Helper ' + (i + 1) + ': ' + (h.job ? 'escorting ' + h.job.g.name : 'idle') + (h.q.length ? ' (+' + h.q.length + ' queued)' : '') + '</span><button ' + (sel ? '' : 'disabled') + ' onclick="assignTo(' + i + ')">Assign</button></div>'; }).join('');
}
function go(o, p, d) {
  var dx = p.x - o.x, dy = p.y - o.y, l = Math.hypot(dx, dy); if (l > 0.01) o.mv = performance.now();
  if (l <= d) { o.x = p.x; o.y = p.y; return true; }
  o.x += dx / l * d; o.y += dy / l * d; return false;
}

function lateRsvp() {
  var n = parseInt($('fam').value, 10); if (n > freeSeats()) { say('Hall is full: only ' + freeSeats() + ' seats left.', 'bad'); return; } var fid = 'LATE' + famN++, add = [];
  for (var i = 0; i < n; i++) add.push({ id: fid + '-' + i, name: 'Late guest ' + fid + '-' + (i + 1), familyId: fid, keepApart: [], grandparent: i === 0 && n >= 4, wheelchair: false });
  planFor(guests, { type: 'add', guests: add }).then(function (o) {
    plan = o.plan; guests = o.guests; var m = reconcile();
    enqueue(add); snd(880, .12); snd(1175, .18, .08, 'sine', .12); log('Late family of ' + n + ' arrives. Moved ' + o.moved + ' seated guests.');
    say('Late RSVP seated: ' + o.moved + ' existing guests moved, ' + plan.unseated.length + ' unseated.', plan.unseated.length ? 'bad' : 'ok');
  }).catch(function (e) { say('RSVP failed: ' + e.message, 'bad'); });
}

function familyLeaves() {
  var seated = guests.filter(function (g) { return agents[g.id] && agents[g.id].state === 'seated' && g.familyId.indexOf('F-') !== 0; });
  if (!seated.length) { say('Nobody is seated yet.', 'bad'); return; }
  var fid = seated[Math.floor(Math.random() * seated.length)].familyId;
  var fam = seated.filter(function (g) { return g.familyId === fid; });
  var evt = { type: 'decline', guestIds: fam.map(function (g) { return g.id; }) };
  fam.forEach(function (g) {
    var a = agents[g.id]; freeSlot(a.tid, g.id); a.state = 'leave';
    a.path = [{ x: 5 + T(a.tid).col * CELL, y: a.y }, { x: 5 + T(a.tid).col * CELL, y: TOP - 20 }, { x: DOORX, y: TOP - 20 }, { x: DOORX, y: -20 }];
    delete tableOf[g.id];
  });
  snd(300, .25, .08, 'triangle'); log('Family ' + fid + ' (' + fam.length + ') is leaving.');
  var ids = {}; evt.guestIds.forEach(function (i) { ids[i] = 1; });
  var pending = fam.length;
  planFor(guests, evt).then(function (o) { plan = o.plan; guests = o.guests; });
  say('Family of ' + fam.length + ' leaves; their seats are free.', 'ok');
}

function stats() {
  var el = $('stats'); if (!plan) { el.innerHTML = ''; return; }
  var vals = Object.keys(agents).map(function (k) { return agents[k]; });
  var seated = vals.filter(function (a) { return a.state === 'seated'; }).length;
  var m = plan.metrics, busy = helpers.filter(function (h) { return h.job; }).length;
  var c = [[seated + ' / ' + guests.length, 'Seated'], [queue.length + vals.filter(function (a) { return a.state === 'wait'; }).length, 'At the door'], [vals.filter(function (a) { return a.state === 'walk'; }).length, 'Being escorted'],
    [busy + ' / ' + helpers.length, 'Helpers busy'], [(m.grandparents - m.grandparentsInDraught) + ' / ' + m.grandparents, 'Grandparents warm'], [plan.violations.length, 'Hard violations']];
  el.innerHTML = c.map(function (x) { return '<div class="st"><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('');
}

function draw() {
  var dpr = window.devicePixelRatio || 1, cw = Math.max(cv.parentNode.clientWidth, 640), ch = cw * H / W;
  cv.style.height = ch + 'px';
  if (cv.width !== Math.round(cw * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  cx.setTransform(cw * dpr / W, 0, 0, cw * dpr / W, 0, 0);
  var dark = matchMedia('(prefers-color-scheme: dark)').matches;
  cx.fillStyle = dark ? '#2a2130' : '#fbf8f2'; cx.fillRect(0, 0, W, H);
  cx.fillStyle = dark ? '#3a2f42' : '#efe6d8'; cx.fillRect(0, 0, W, TOP - 40);
  cx.fillStyle = '#3b1a45'; cx.fillRect(DOORX - 40, 0, 80, 8);
  cx.fillStyle = dark ? '#d8c9e0' : '#3b1a45'; cx.font = '600 13px sans-serif'; cx.textAlign = 'center'; cx.fillText('ENTRANCE (cold draught)', DOORX, 28);
  cx.fillStyle = 'rgba(120,170,230,.18)'; cx.fillRect(0, TOP - 40, 6 + 0, H);
  cx.fillStyle = dark ? '#4a2f55' : '#e9c6d6'; cx.fillRect(W / 2 - 150, STY - 28, 300, 56); cx.fillStyle = '#c2185b'; cx.fillRect(W / 2 - 150, STY - 28, 300, 6);
  cx.fillStyle = '#f2a93b'; cx.fillRect(W / 2 - 120, STY - 62, 6, 62); cx.fillRect(W / 2 + 114, STY - 62, 6, 62); cx.fillRect(W / 2 - 120, STY - 66, 240, 6);
  cx.fillStyle = dark ? '#fff' : '#3b1a45'; cx.font = '600 11px sans-serif'; cx.textAlign = 'center'; cx.fillText('MANDAP · STAGE', W / 2, STY + 22);
  var byT = {}; guests.forEach(function (g) { var a = agents[g.id]; if (a && a.tid && a.state !== 'leave') (byT[a.tid] = byT[a.tid] || []).push(g); });
  var badT = {}; if (plan) plan.violations.forEach(function (v) { if (v.tableId) badT[v.tableId] = 1; });
  var hiT = selG && agents[selG] && plan ? plan.assignments[selG] : findT;
  venue.tables.forEach(function (t) {
    var c = ctr(t);
    if (hiT === t.id) { cx.beginPath(); cx.arc(c.x, c.y, 46 + Math.sin(performance.now() / 200) * 3, 0, 7); cx.strokeStyle = '#e0245e'; cx.lineWidth = 3; cx.setLineDash([6, 4]); cx.stroke(); cx.setLineDash([]); }
    if (t.draught) { cx.fillStyle = 'rgba(120,170,230,.22)'; cx.fillRect(c.x - 52, c.y - 52, 104, 104);
      for (var w = 0; w < 3; w++) { var ph = (performance.now() / 900 + w / 3 + t.col * .17 + t.row * .11) % 1, yy = c.y - 30 + w * 30, xx = c.x - 50 + ph * 90; cx.strokeStyle = 'rgba(90,140,210,.5)'; cx.lineWidth = 1.5; cx.beginPath(); cx.moveTo(xx, yy); cx.lineTo(xx + 12, yy); cx.stroke(); } }
    cx.beginPath(); cx.arc(c.x, c.y, 24, 0, 7); cx.fillStyle = 'rgba(242,169,59,' + (0.25 + t.warmth * 0.6).toFixed(2) + ')'; cx.fill();
    cx.lineWidth = selected === t.id ? 4 : 2; cx.strokeStyle = badT[t.id] ? '#b3261e' : (selected === t.id ? '#231a2b' : '#8b7a96'); cx.stroke();
    for (var i = 0; i < t.capacity; i++) { var a = i / 8 * Math.PI * 2 - Math.PI / 2; cx.beginPath(); cx.arc(c.x + Math.cos(a) * 34, c.y + Math.sin(a) * 34, 5, 0, 7); cx.fillStyle = occ[t.id][i] ? 'rgba(0,0,0,.12)' : (dark ? '#4a3d54' : '#d9cfe0'); cx.fill(); }
    cx.fillStyle = '#231a2b'; cx.font = '600 11px sans-serif'; cx.textAlign = 'center'; cx.fillText(t.id.slice(1) + (t.accessible ? '♿' : ''), c.x, c.y + 4);
  });
  var now = performance.now(), items = [];
  Object.keys(agents).forEach(function (k) { var a = agents[k], g = a.g, q = hs(g.id); items.push({ x: a.x, y: a.state === 'seated' ? a.y + 2 : a.y, skin: SK[q % 4], hair: g.grandparent ? '#d4d4d4' : HR[(q >> 3) % 4], shirt: color(g.familyId), grand: g.grandparent, chair: g.wheelchair, sit: a.state === 'seated', walk: now - (a.mv || 0) < 120, sel: selG === g.id || (selM && selM.g.id === g.id) }); });
  helpers.forEach(function (h) { items.push({ x: h.x, y: h.y, skin: SK[h.id % 4], hair: HR[h.id % 4], shirt: '#5b1fa8', helper: 1, label: h.id + 1, sel: selH === h.id, walk: now - (h.mv || 0) < 120 }); });
  if (couple.st !== 'hidden') { var dn = couple.st === 'dance' ? Math.sin(now / 180) * 3 : 0;
    items.push({ x: couple.b.x, y: couple.b.y + dn, skin: SK[1], hair: HR[2], shirt: '#c2185b', crown: '#ffd24a', sit: couple.st === 'walk', walk: now - (couple.b.mv || 0) < 120 });
    items.push({ x: couple.g.x, y: couple.g.y - dn, skin: SK[2], hair: HR[0], shirt: '#f3e3c3', crown: '#c2185b', sit: couple.st === 'walk', walk: now - (couple.g.mv || 0) < 120 }); }
  if (couple.st !== 'hidden') {
    var pk = couple.pk, on = couple.st === 'walk';
    if (on) { cx.fillStyle = '#c2185b'; cx.fillRect(pk.x - 17, pk.y - 22, 34, 30); cx.fillStyle = '#f2a93b'; cx.fillRect(pk.x - 19, pk.y - 26, 38, 5); cx.fillRect(pk.x - 17, pk.y + 8, 34, 3);
      [[-22, -6], [22, -6], [-22, 16], [22, 16]].forEach(function (o, i) { items.push({ x: pk.x + o[0], y: pk.y + o[1], skin: SK[i % 4], hair: HR[i % 4], shirt: '#ff8f00', walk: true }); }); }
    [[-45, 46], [-15, 46], [15, 46], [45, 46], [-30, 72], [30, 72]].forEach(function (o, i) { var sw = Math.sin(now / 140 + i * 1.3); items.push({ x: pk.x + o[0] + sw * 6, y: pk.y + o[1] - Math.abs(sw) * 3, skin: SK[(i + 1) % 4], hair: HR[i % 4], shirt: ['#e91e63', '#ff9800', '#9c27b0', '#009688', '#f44336', '#3f51b5'][i], walk: true }); });
    [[-95, '#2e7d32'], [-60, '#ad1457'], [60, '#1565c0'], [95, '#6a1b9a']].forEach(function (o, i) { items.push({ x: DOORX + o[0], y: STY - 10, skin: SK[i % 4], hair: i % 2 ? '#d4d4d4' : HR[i % 4], shirt: o[1] }); });
    items.push({ x: DOORX, y: STY - 26, skin: SK[2], hair: '#eee', shirt: '#ff8f00' });
  }
  items.sort(function (p, q) { return p.y - q.y; }).forEach(person);
  parts.forEach(function (p) { cx.fillStyle = p.c; cx.fillRect(p.x, p.y, 4, 4); });
  if (couple.st !== 'hidden') { tag('Pandit', DOORX, STY - 52, '#ff8f00'); tag('Parents', DOORX - 78, STY - 36, '#555'); tag('Parents', DOORX + 78, STY - 36, '#555'); if (couple.st === 'walk') tag('Palki entry', couple.pk.x, couple.pk.y - 40, '#c2185b'); tag('Bride', couple.b.x, couple.b.y - 30, '#c2185b'); tag('Groom', couple.g.x, couple.g.y - 30, '#8a5a00'); }
  function tag(t, x, y, bg) { cx.font = '600 10px sans-serif'; cx.textAlign = 'center'; var w = cx.measureText(t).width + 8; cx.fillStyle = bg; cx.fillRect(x - w / 2, y - 9, w, 13); cx.fillStyle = '#fff'; cx.fillText(t, x, y + 1); }
  Object.keys(agents).forEach(function (k) { var a = agents[k]; if (a.state === 'wait' || selG === k) tag(a.g.name + (a.g.wheelchair ? ' ♿' : ''), a.x, a.y - 30, selG === k ? '#e0245e' : 'rgba(35,26,43,.8)'); });
  if (drag && dragged) { cx.beginPath(); cx.arc(drag.x, drag.y, 9, 0, 7); cx.fillStyle = 'rgba(224,36,94,.7)'; cx.fill(); tag(drag.a.g.name, drag.x, drag.y - 16, '#e0245e'); }
  helpers.forEach(function (h) { if (h.job) tag('→ ' + h.job.g.name.split(' ')[0], h.x, h.y - 30, '#5b1fa8'); });
  cv._scale = cw / W;
}

function side(t) {
  var list = guests.filter(function (g) { var a = agents[g.id]; return a && a.tid === t.id && a.state !== 'leave'; });
  $('st').textContent = t.id + ' · warmth ' + t.warmth + (t.draught ? ' · draughty' : '') + (t.accessible ? ' · accessible' : '');
  $('sl').innerHTML = list.length ? list.map(function (g) { return '<li>' + g.name + (g.grandparent ? ' (grandparent)' : '') + (g.wheelchair ? ' (wheelchair)' : '') + '</li>'; }).join('') : '<li>No one seated here yet</li>';
}
cv.addEventListener('click', function (e) {
  if (dragged) { dragged = false; return; }
  var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / cv._scale, y = (e.clientY - r.top) / cv._scale;
  var hh = null; helpers.forEach(function (h) { if (Math.hypot(h.x - x, h.y - y) < 20) hh = h; });
  if (hh) { selH = hh.id; if (selG) window.assignTo(hh.id); else say('Helper ' + (hh.id + 1) + ' selected. Now click a waiting guest.'); return; }
  var pick = null; Object.keys(agents).forEach(function (k) { var a = agents[k]; if (a.state === 'wait' && !a.helper && Math.hypot(a.x - x, a.y - y) < 20) pick = a; });
  if (pick) { selG = pick.g.id; if (selH !== null) { window.assignTo(selH); } else say('Selected ' + pick.g.name + (pick.g.wheelchair ? ' (wheelchair)' : '') + (pick.g.grandparent ? ' (grandparent)' : '') + '. Plan seat: ' + plan.assignments[pick.g.id] + '. Now click a helper.'); return; }
  if (!selM) { var sa = seatedAt({ x: x, y: y }); if (sa) { selM = sa; say('Moving ' + sa.g.name + ': click the table you want them at (or drag them there).'); return; } }
  var best = null; venue.tables.forEach(function (t) { var c = ctr(t); if (Math.hypot(c.x - x, c.y - y) < 48) best = t; });
  if (selM) { if (best) tryMove(selM, best); else say('Move cancelled.'); selM = null; return; }
  if (best) { selected = best.id; side(best); }
});

function rules() {
  if (!plan) { $('rules').innerHTML = ''; return; }
  var u1 = guests.filter(function (g) { return /Uncle Ramesh/.test(g.name); })[0], u2 = guests.filter(function (g) { return /Uncle Suresh/.test(g.name); })[0];
  var v = function (t) { return plan.violations.some(function (x) { return x.type === t; }); }, m = plan.metrics;
  var r = [[plan.unseated.length === 0, 'Everyone has a seat (' + m.seated + '/' + guests.length + ')'],
    [m.grandparentsInDraught === 0, 'All ' + m.grandparents + ' grandparents away from the draught'],
    [!v('wheelchair'), m.wheelchairUsers + ' wheelchair users at accessible tables, 2 seats each'],
    [!v('capacity'), 'No table over capacity'],
    [!!(u1 && u2 && plan.assignments[u1.id] !== plan.assignments[u2.id]), 'Uncles Ramesh and Suresh apart (' + (u1 ? plan.assignments[u1.id] : '?') + ' vs ' + (u2 ? plan.assignments[u2.id] : '?') + ')']];
  var s = JSON.stringify(r); if (s === rsig) return; rsig = s;
  $('rules').innerHTML = r.map(function (x) { return '<li style="padding:2px 0;color:var(--' + (x[0] ? 'ok' : 'bad') + ')">' + (x[0] ? '✓ ' : '✗ ') + x[1] + '</li>'; }).join('');
}
$('find').oninput = function () {
  var q = this.value.trim().toLowerCase(); findT = null; if (q.length < 2 || !plan) return;
  var g = guests.filter(function (x) { return x.name.toLowerCase().indexOf(q) >= 0 && plan.assignments[x.id]; })[0];
  if (g) { findT = plan.assignments[g.id]; selected = findT; side(T(findT)); say(g.name + ' is at table ' + findT + '.', 'ok'); } else say('No guest matches "' + q + '".', 'bad');
};
function cmp() {
  var na = {}, ti = 0, used = 0, ts = venue.tables;
  guests.forEach(function (g) { var c = g.wheelchair ? 2 : 1; while (ti < ts.length && used + c > ts[ti].capacity) { ti++; used = 0; } if (ti < ts.length) { na[g.id] = ts[ti].id; used += c; } });
  var nv = S.validatePlan(venue, guests, na), nm = S.summarize(venue, guests, na), m = plan.metrics;
  var rows = [['Hard-rule violations', nv.length, plan.violations.length], ['Grandparents in draught', nm.grandparentsInDraught, m.grandparentsInDraught], ['Families split', nm.familiesSplit, m.familiesSplit]];
  $('cmp').innerHTML = '<table style="width:100%;border-collapse:collapse"><tr style="text-align:left"><th></th><th>Naive</th><th>Solver</th></tr>' + rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td style="color:var(--bad)"><b>' + r[1] + '</b></td><td style="color:var(--ok)"><b>' + r[2] + '</b></td></tr>'; }).join('') + '</table><div style="color:var(--mut);margin-top:4px">Naive = fill tables in guest-list order, ignoring all rules.</div>';
}
function freeSeats() { return venue.tables.reduce(function (s, t) { return s + t.capacity; }, 0) - guests.reduce(function (s, g) { return s + (g.wheelchair ? 2 : 1); }, 0); }
function stress() {
  var add = [], free = freeSeats();
  for (var f = 0; f < 3; f++) { var n = 2 + Math.floor(Math.random() * 2); if (free < n) break; free -= n; var fid = 'LATE' + famN++; for (var i = 0; i < n; i++) add.push({ id: fid + '-' + i, name: 'Late guest ' + fid + '-' + (i + 1), familyId: fid, keepApart: [], grandparent: i === 0 && n === 3, wheelchair: false }); }
  if (!add.length) { say('Hall is full: no free seats for more families.', 'bad'); return; }
  planFor(guests, { type: 'add', guests: add }).then(function (o) {
    plan = o.plan; guests = o.guests; reconcile(); enqueue(add);
    log('Stress test: late families (' + add.length + ' guests). Moved ' + o.moved + ' seated guests.');
    var bad = plan.violations.length || plan.unseated.length;
    say('Stress test: ' + o.moved + ' existing guests moved, ' + plan.unseated.length + ' unseated, ' + plan.violations.length + ' violations.', bad ? 'bad' : 'ok'); snd(1046, .4, .1);
  }).catch(function (e) { say('Stress test failed: ' + e.message, 'bad'); });
}
function demo() {
  if (demoT) return; speed = 4; $('speed').value = '4'; var ds = 0; if (!running) start();
  say('Guided demo running: watch the log and the rules panel.', 'ok');
  demoT = setInterval(function () {
    if (!running) return;
    var s = Object.keys(agents).filter(function (k) { return agents[k].state === 'seated'; }).length;
    if (ds === 0 && s >= 100) { ds = 1; say('Demo: a late family RSVPs, existing guests barely move.', 'ok'); lateRsvp(); }
    else if (ds === 1 && s >= 150) { ds = 2; say('Demo: a family leaves and frees seats.', 'ok'); familyLeaves(); }
    else if (ds === 2 && s >= 200) { ds = 3; say('Demo: stress test, three more families arrive.', 'ok'); stress(); }
    else if (ds === 3 && s >= 280) { ds = 4; say('Demo: the bride and groom arrive in a palki!', 'ok'); if (couple.st === 'hidden') $('couple').click(); }
    else if (ds === 4 && couple.st === 'stage') { ds = 5; $('dance').click(); say('Demo complete. Now try assigning helpers or dragging guests yourself.', 'ok'); clearInterval(demoT); demoT = null; }
  }, 700);
}
function bar() {
  var m = [[0, 2, 3, 4, 3, 2, 1, 0], [4, 5, 4, 3, 2, 3, 1, 0]][musBar++ % 2], sc = [293.66, 311.13, 369.99, 392, 440, 466.16, 554.37, 587.33];
  for (var b = 0; b < 4; b++) { snd(85, .2, .22, 'sine', b * .5); snd(1800, .05, .04, 'square', b * .5 + .25); }
  m.forEach(function (n, i) { snd(sc[n], .3, .05, 'triangle', i * .25); });
}
function music(on) {
  if (on === true && playing) return;
  playing = on === undefined ? !playing : on; $('music').textContent = playing ? '⏸ Music' : '🎵 Music';
  clearInterval(musT); musT = null; if (songEl) songEl.pause();
  if (!playing) return;
  if (songUrl) { songEl = songEl || Object.assign(new Audio(songUrl), { loop: true }); songEl.muted = muted; songEl.play().catch(function () { say('That song could not be played here, so the built-in wedding music is playing.', 'bad'); songUrl = ''; songEl = null; playing = false; music(true); }); return; }
  bar(); musT = setInterval(bar, 2000);
}
function burst(x, y, n) { for (var i = 0; i < n; i++) { var t = Math.random() * 6.28, s = 40 + Math.random() * 140; parts.push({ x: x, y: y, vx: Math.cos(t) * s, vy: Math.sin(t) * s - 90, l: 1.6 + Math.random(), c: ['#f2a93b', '#e0245e', '#5b1fa8', '#1b6b5f', '#fff'][i % 5] }); } }
function frame(ts) {
  var dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
  if (running && !paused && plan) step(dt);
  var ns = 0; Object.keys(agents).forEach(function (k) { if (agents[k].state === 'seated') ns++; });
  if (ns > lastS && ts - lastTick > 140) { snd(420 + (ns % 5) * 40, .06, .03); lastTick = ts; } lastS = ns;
  parts.forEach(function (p) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt; p.l -= dt; }); parts = parts.filter(function (p) { return p.l > 0; });
  if (couple.st === 'dance' && Math.random() < .05) burst(40 + Math.random() * (W - 80), 40 + Math.random() * (H - 80), 14);
  if (couple.st === 'walk') { var rr = cv.getBoundingClientRect(); window.scrollBy(0, (rr.top + couple.pk.y * cv._scale) - innerHeight / 2); }
  draw(); stats(); hp(); rules(); if (selected) side(T(selected));
  requestAnimationFrame(frame);
}

$('start').onclick = function () { snd(523, .15); start(); };
$('couple').onclick = function () { if (couple.st === 'hidden') { couple.st = 'walk'; music(true); log('The bride and groom enter through the main aisle.'); say('The couple is walking to the mandap…', 'ok'); if (!playing) snd(660, .4, .08); } };
$('dance').onclick = function () { if (couple.st === 'hidden' || couple.st === 'walk') { say('Let the couple enter first.', 'bad'); return; } couple.st = couple.st === 'dance' ? 'stage' : 'dance'; if (couple.st === 'dance') { burst(DOORX, STY - 30, 60); if (!playing) { snd(784, .3, .1); snd(988, .3, .1, 'sine', .2); snd(1175, .5, .1, 'sine', .4); } log('Dance floor is open! Confetti time.'); } this.textContent = couple.st === 'dance' ? '⏹ Stop dance' : '💃 Dance'; };
$('stress').onclick = stress;
$('demo').onclick = demo;
$('music').onclick = function () { music(); };
$('loadsong').onclick = function () { $('songfile').click(); };
$('songfile').onchange = function () { var f = this.files[0]; if (!f) return; if (songEl) { songEl.pause(); songEl = null; } songUrl = URL.createObjectURL(f); log('Song loaded: ' + f.name); say('Loaded: ' + f.name, 'ok'); music(true); };
$('mute').onclick = function () { muted = !muted; if (songEl) songEl.muted = muted; this.textContent = muted ? '🔇' : '🔊'; };
$('pause').onclick = function () { paused = !paused; this.textContent = paused ? 'Resume' : 'Pause'; };
$('speed').onchange = function () { speed = +this.value; };
$('late').onclick = lateRsvp;
$('mode').onchange = function () { manual = this.value === 'manual'; say(manual ? 'Manual mode: click a waiting guest, then assign a helper.' : 'Auto mode: helpers pick guests themselves.', 'ok'); };
$('leave').onclick = familyLeaves;
$('reset').onclick = function () { $('pause').textContent = 'Pause'; init(); $('stats').innerHTML = ''; };
init(); requestAnimationFrame(frame);
})();
