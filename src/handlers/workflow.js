'use strict';

// Lambda handlers used as Step Functions tasks. Each takes the state machine's JSON and returns JSON.

const { validateInput } = require('../validate');
const { solve, repair, applyRsvp, validatePlan } = require('../solver');

async function validate(event) {
  const errors = validateInput(event);
  return { ok: errors.length === 0, errors };
}

async function generatePlan(event) {
  const result = solve(event.venue, event.guests, { seed: event.seed });
  return result;
}

async function repairPlan(event) {
  return repair(event.venue, event.guests, event.plan.assignments);
}

async function validateRsvp(event) {
  const errors = [];
  if (!event.plan || !event.plan.assignments) errors.push('plan with assignments is required');
  if (!event.rsvp || !['add', 'decline'].includes(event.rsvp.type)) errors.push('rsvp.type must be add or decline');
  if (event.rsvp && event.rsvp.type === 'add' && !(Array.isArray(event.rsvp.guests) && event.rsvp.guests.length)) {
    errors.push('rsvp.guests must list the new guests');
  }
  if (event.rsvp && event.rsvp.type === 'decline' && !(Array.isArray(event.rsvp.guestIds) && event.rsvp.guestIds.length)) {
    errors.push('rsvp.guestIds must list the guests who declined');
  }
  return { ok: errors.length === 0, errors };
}

async function applyRsvpTask(event) {
  const out = applyRsvp(event.venue, event.guests, event.plan.assignments, event.rsvp);
  return {
    plan: { assignments: out.assignments, unseated: out.unseated, violations: out.violations, violationCount: out.violationCount, metrics: out.metrics },
    guests: out.guestList,
    moved: out.moved,
  };
}

// Saves the finished plan. Uses DynamoDB when PLANS_TABLE is set (AWS SDK v3 ships with the Node 20 Lambda runtime).
async function savePlan(event) {
  const table = process.env.PLANS_TABLE;
  const planId = event.planId || 'plan-' + Date.now();
  const item = { planId, savedAt: new Date().toISOString(), venue: event.venue, guests: event.guests, plan: event.plan };
  if (!table) return { planId, saved: false, reason: 'PLANS_TABLE not set' };
  const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
  const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
  await client.send(new PutCommand({ TableName: table, Item: item }));
  return { planId, saved: true };
}

async function loadPlan(event) {
  const table = process.env.PLANS_TABLE;
  if (!table) throw new Error('PLANS_TABLE not set');
  const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
  const { DynamoDBDocumentClient, GetCommand } = require('@aws-sdk/lib-dynamodb');
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const res = await client.send(new GetCommand({ TableName: table, Key: { planId: event.planId } }));
  if (!res.Item) throw new Error('plan not found: ' + event.planId);
  return { venue: res.Item.venue, guests: res.Item.guests, plan: res.Item.plan, planId: res.Item.planId, rsvp: event.rsvp };
}

module.exports = {
  validate,
  generatePlan,
  repairPlan,
  validateRsvp,
  applyRsvp: applyRsvpTask,
  savePlan,
  loadPlan,
  // exported for tests
  _validatePlan: validatePlan,
};
