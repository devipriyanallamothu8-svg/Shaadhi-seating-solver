'use strict';

// API Gateway (HTTP API, payload v2) entry point.
//   POST /plans            { venue, guests }          -> runs the seating workflow, returns the plan
//   POST /plans/{id}/rsvp  { rsvp }                   -> loads the saved plan, runs the RSVP workflow
//
// The Step Functions client is injected so the routes can be tested without AWS.

function json(statusCode, body) {
  return { statusCode, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) };
}

function defaultRunner() {
  const { SFNClient, StartSyncExecutionCommand } = require('@aws-sdk/client-sfn');
  const client = new SFNClient({});
  return async function run(stateMachineArn, input) {
    const res = await client.send(new StartSyncExecutionCommand({ stateMachineArn, input: JSON.stringify(input) }));
    if (res.status !== 'SUCCEEDED') {
      const err = new Error(res.error || 'workflow failed');
      err.cause = res.cause;
      throw err;
    }
    return JSON.parse(res.output);
  };
}

function makeHandler(run) {
  return async function handler(event) {
    const method = (event.requestContext && event.requestContext.http && event.requestContext.http.method) || event.httpMethod;
    const path = event.rawPath || event.path || '';
    if (method === 'OPTIONS') return json(204, {});
    let body;
    try {
      body = event.body ? JSON.parse(event.body) : {};
    } catch (e) {
      return json(400, { error: 'body must be valid JSON' });
    }
    try {
      if (method === 'POST' && /^\/plans\/?$/.test(path)) {
        const out = await (run || defaultRunner())(process.env.SEATING_WORKFLOW_ARN, body);
        return json(200, out);
      }
      const m = /^\/plans\/([^/]+)\/rsvp\/?$/.exec(path);
      if (method === 'POST' && m) {
        const out = await (run || defaultRunner())(process.env.RSVP_WORKFLOW_ARN, { planId: decodeURIComponent(m[1]), rsvp: body.rsvp });
        return json(200, out);
      }
      return json(404, { error: 'not found' });
    } catch (err) {
      return json(422, { error: err.message, cause: err.cause });
    }
  };
}

exports.makeHandler = makeHandler;
exports.handler = makeHandler();
