'use strict';

// Bundles the solver for the browser so the Amplify-hosted page can run it without a backend.
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');

esbuild
  .build({
    entryPoints: [path.join(root, 'src', 'browser.js')],
    outfile: path.join(root, 'frontend', 'solver.bundle.js'),
    bundle: true,
    format: 'iife',
    globalName: 'SeatingSolver',
    platform: 'browser',
    target: 'es2019',
    minify: true,
    logLevel: 'info',
  })
  .catch(() => process.exit(1));
