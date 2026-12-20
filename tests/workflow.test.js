'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runStateMachine } = require('../src/simulator');
const wf = require('../src/handlers/workflow');
const { makeHandler } = require('../src/handlers/api');
const { makeVenue } = require('../src/venue');
const { generateSampleGuests } = require('../src/sample');

const root = path.join(__dirname, '..');
const seatingAsl = JSON.parse(fs.readFileSync(path.join(root, 'statemachines', 'seating-workflow.asl.json'), 'utf8'));
const rsvpAsl = JSON.parse(fs.readFileSync(path.join(root, 'statemachines', 'rsvp-workflow.asl.json'), 'utf8'));
const template = fs.readFileSync(path.join(root, 'template.yaml'), 'utf8');

const venue = makeVenue();
const guests = generateSampleGuests({ count: 400 });

// In-memory stand-ins for the DynamoDB-backed tasks.
function makeFunctions() {
  const store = new Map();
  return {
    store,
    fns: {
      ValidateFnArn: wf.validate,
      GeneratePlanFnArn: wf.generatePlan,
      RepairPlanFnArn: wf.repairPlan,
      ValidateRsvpFnArn: wf.validateRsvp,
      ApplyRsvpFnArn: wf.applyRsvp,
      SavePlanFnArn: async (e) => { store.set('plan-1', { venue: e.venue, guests: e.guests, plan: e.plan }); return { planId: 'plan-1', saved: true }; },
      LoadPlanFnArn: async (e) => ({ ...store.get(e.planId), planId: e.planId, rsvp: e.rsvp }),
    },
  };
}

test('seating workflow succeeds for 400 guests and saves a violation-free plan', async () => {
  const { fns, store } = makeFunctions();
  const run = await runStateMachine(seatingAsl, { venue, guests }, fns);
  assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run));
  assert.equal(run.output.plan.violationCount, 0);
  assert.deepEqual(run.path, ['ValidateInput', 'IsValid', 'GeneratePlan', 'CheckViolations', 'SavePlan', 'Done']);
  assert.ok(store.has('plan-1'));
});

test('seating workflow fails fast on invalid input', async () => {
  const { fns } = makeFunctions();
  const run = await runStateMachine(seatingAsl, { venue, guests: [] }, fns);
  assert.equal(run.status, 'FAILED');
  assert.equal(run.error, 'InvalidInput');
  assert.ok(!run.path.includes('GeneratePlan'));
});

test('seating workflow takes the repair branch when the generated plan has violations', async () => {
  const { fns } = makeFunctions();
  const a = guests.find((g) => g.name.startsWith('Uncle Ramesh'));
  const b = guests.find((g) => g.name.startsWith('Uncle Suresh'));
  fns.GeneratePlanFnArn = async (e) => {
    const good = await wf.generatePlan(e);
    const assignments = Object.assign({}, good.assignments, { [b.id]: good.assignments[a.id] });
    const violations = wf._validatePlan(e.venue, e.guests, assignments);
    return Object.assign({}, good, { assignments, violations, violationCount: violations.length });
  };
  const run = await runStateMachine(seatingAsl, { venue, guests }, fns);
  assert.equal(run.status, 'SUCCEEDED');
  assert.ok(run.path.includes('RepairPlan'));
  assert.equal(run.output.plan.violationCount, 0);
});

test('a task that throws goes to the Catch and fails the workflow', async () => {
  const { fns } = makeFunctions();
  fns.GeneratePlanFnArn = async () => { throw new Error('boom'); };
  const run = await runStateMachine(seatingAsl, { venue, guests }, fns);
  assert.equal(run.status, 'FAILED');
  assert.equal(run.error, 'WorkflowFailed');
});

test('RSVP workflow adds a late family to the saved plan without moving anyone', async () => {
  const { fns } = makeFunctions();
  const first = await runStateMachine(seatingAsl, { venue, guests: guests.slice(0, 380) }, fns);
  assert.equal(first.status, 'SUCCEEDED');
  const late = [0, 1, 2, 3].map((i) => ({ id: 'L' + i, name: 'Late ' + i, familyId: 'LATE', keepApart: [] }));
  const run = await runStateMachine(rsvpAsl, { planId: 'plan-1', rsvp: { type: 'add', guests: late } }, fns);
  assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run));
  assert.equal(run.output.moved, 0);
  assert.equal(run.output.plan.unseated.length, 0);
  assert.equal(run.output.guests.length, 384);
});

test('RSVP workflow rejects a malformed RSVP', async () => {
  const { fns } = makeFunctions();
  await runStateMachine(seatingAsl, { venue, guests }, fns);
  const run = await runStateMachine(rsvpAsl, { planId: 'plan-1', rsvp: { type: 'add', guests: [] } }, fns);
  assert.equal(run.status, 'FAILED');
  assert.equal(run.error, 'InvalidRsvp');
});

test('every function placeholder used in the ASL files is wired up in template.yaml', () => {
  for (const asl of [seatingAsl, rsvpAsl]) {
    const keys = Object.values(asl.States).filter((s) => s.Type === 'Task').map((s) => s.Resource.replace(/^\$\{|\}$/g, ''));
    for (const k of keys) assert.ok(template.includes(k + ':'), k + ' missing from template.yaml DefinitionSubstitutions');
  }
});

test('every Lambda handler named in template.yaml exists in src/handlers/index.js', () => {
  const index = require('../src/handlers');
  const names = [...template.matchAll(/Handler: handlers\/index\.(\w+)/g)].map((m) => m[1]);
  assert.ok(names.length >= 8);
  for (const n of names) assert.equal(typeof index[n], 'function', n + ' is not exported');
});

test('API routes call the right workflow and map failures to 422', async () => {
  const calls = [];
  const handler = makeHandler(async (arn, input) => { calls.push([arn, input]); if (input.rsvp && input.rsvp.fail) throw new Error('nope'); return { ok: true }; });
  process.env.SEATING_WORKFLOW_ARN = 'arn:seat';
  process.env.RSVP_WORKFLOW_ARN = 'arn:rsvp';
  const post = (p, body) => handler({ rawPath: p, requestContext: { http: { method: 'POST' } }, body: JSON.stringify(body) });

  assert.equal((await post('/plans', { venue, guests })).statusCode, 200);
  assert.equal(calls[0][0], 'arn:seat');
  assert.equal((await post('/plans/abc/rsvp', { rsvp: { type: 'add' } })).statusCode, 200);
  assert.deepEqual(calls[1], ['arn:rsvp', { planId: 'abc', rsvp: { type: 'add' } }]);
  assert.equal((await post('/plans/abc/rsvp', { rsvp: { fail: true } })).statusCode, 422);
  assert.equal((await post('/nope', {})).statusCode, 404);
  assert.equal((await handler({ rawPath: '/plans', requestContext: { http: { method: 'POST' } }, body: '{bad' })).statusCode, 400);
});

test('savePlan skips DynamoDB when no table is configured', async () => {
  delete process.env.PLANS_TABLE;
  const out = await wf.savePlan({ venue, guests: [], plan: {} });
  assert.equal(out.saved, false);
});
