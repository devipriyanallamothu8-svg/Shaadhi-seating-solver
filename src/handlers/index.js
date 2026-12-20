'use strict';

// One Lambda entry file per task, so each Lambda in template.yaml can point at a short handler name.
const wf = require('./workflow');

exports.validate = wf.validate;
exports.generatePlan = wf.generatePlan;
exports.repairPlan = wf.repairPlan;
exports.validateRsvp = wf.validateRsvp;
exports.applyRsvp = wf.applyRsvp;
exports.savePlan = wf.savePlan;
exports.loadPlan = wf.loadPlan;
exports.api = require('./api').handler;
