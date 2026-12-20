'use strict';

// A small local interpreter for the Amazon States Language features used in statemachines/*.asl.json:
// Task (with Catch), Choice (BooleanEquals, NumericGreaterThan), Pass (Parameters), Succeed, Fail.
// It lets the workflows run in tests without AWS. It does not replace testing on real Step Functions.

function getPath(obj, path) {
  if (path === '$') return obj;
  return path.replace(/^\$\./, '').split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setPath(obj, path, value) {
  if (path === '$') return value;
  const keys = path.replace(/^\$\./, '').split('.');
  const out = Object.assign({}, obj);
  let cur = out;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) cur[k] = value;
    else {
      cur[k] = Object.assign({}, cur[k]);
      cur = cur[k];
    }
  });
  return out;
}

function resolveParameters(params, input) {
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    if (k.endsWith('.$')) out[k.slice(0, -2)] = getPath(input, v);
    else out[k] = v;
  }
  return out;
}

function matchChoice(rule, data) {
  const v = getPath(data, rule.Variable);
  if ('BooleanEquals' in rule) return v === rule.BooleanEquals;
  if ('NumericGreaterThan' in rule) return typeof v === 'number' && v > rule.NumericGreaterThan;
  throw new Error('Choice operator not supported by the simulator: ' + JSON.stringify(rule));
}

/**
 * @param definition parsed ASL JSON
 * @param input      execution input
 * @param functions  map of placeholder name (e.g. "ValidateFnArn") to async function
 * @returns {{status, output?, error?, cause?, path: string[]}}
 */
async function runStateMachine(definition, input, functions) {
  let data = input;
  let name = definition.StartAt;
  const path = [];
  for (let steps = 0; steps < 100; steps++) {
    const state = definition.States[name];
    if (!state) throw new Error('unknown state ' + name);
    path.push(name);
    switch (state.Type) {
      case 'Task': {
        const key = state.Resource.replace(/^\$\{|\}$/g, '');
        const fn = functions[key];
        if (!fn) throw new Error('no function provided for ' + state.Resource);
        try {
          const result = await fn(data);
          data = setPath(data, state.ResultPath || '$', result);
          name = state.Next;
        } catch (err) {
          const catcher = (state.Catch || []).find((c) => c.ErrorEquals.includes('States.ALL'));
          if (!catcher) return { status: 'FAILED', error: 'States.TaskFailed', cause: err.message, path };
          data = setPath(data, catcher.ResultPath || '$', { Error: err.name, Cause: err.message });
          name = catcher.Next;
        }
        break;
      }
      case 'Choice': {
        const hit = state.Choices.find((r) => matchChoice(r, data));
        name = hit ? hit.Next : state.Default;
        if (!name) return { status: 'FAILED', error: 'States.NoChoiceMatched', path };
        break;
      }
      case 'Pass':
        data = state.Parameters ? resolveParameters(state.Parameters, data) : data;
        name = state.Next;
        break;
      case 'Succeed':
        return { status: 'SUCCEEDED', output: data, path };
      case 'Fail':
        return { status: 'FAILED', error: state.Error, cause: state.Cause, path };
      default:
        throw new Error('state type not supported by the simulator: ' + state.Type);
    }
  }
  throw new Error('too many steps; possible loop');
}

module.exports = { runStateMachine };
