# Shaadi Seating Solver
Intelligent wedding guest seating, built for the AWS Winter Hacks problem: seat 400 guests at a winter wedding, keep grandparents away from the draught, leave space for wheelchairs, keep two uncles at separate tables, and cope with last-minute RSVPs.

Stack: AWS Lambda, AWS Step Functions, AWS Amplify (plus DynamoDB and API Gateway).

## What it does
- **Seating algorithm** (`src/solver.js`): places whole families first (grandparents and wheelchair users get first pick of warm, accessible tables), then improves the plan with a seeded hill-climb.
- **Hard rules, never broken:** table capacity (a wheelchair user takes two seats), wheelchair users only at accessible tables (max 2 per table), keep-apart pairs never share a table.
- **Soft rules, optimised:** grandparents on warm tables away from the draught, families together, everyone mildly prefers warm tables.
- **Late RSVP** (`applyRsvp`): seats a new family or frees seats without reshuffling the hall. It reports how many seated guests had to move (usually 0).
- **Step Functions** (`statemachines/`): `seating-workflow` (validate, generate, repair if needed, save) and `rsvp-workflow` (load, validate, apply, repair if needed, save).
- **Lambda handlers** (`src/handlers/`): one per task, plus an API Gateway handler.
- **Frontend** (`frontend/`): static page for Amplify Hosting. It runs the solver in the browser until you set the API URL.

## Status
- Done and tested locally: solver, late RSVP logic, validation, API routes, both Step Functions definitions (run through a local simulator in `src/simulator.js`).
- Not verified on AWS: deploying the SAM template, real Step Functions executions, DynamoDB, API Gateway, Amplify Hosting. See `docs/DEPLOY.md`.

## Run locally (Node 20+)
    npm install
    npm test         # unit and workflow tests
    npm run demo     # seat 380 guests, then add a late family
    npm run build    # bundles the solver into frontend/solver.bundle.js

Then open `frontend/index.html` in a browser.

## Layout
    src/                solver, validation, venue, sample data, simulator
    src/handlers/       Lambda handlers and API route
    statemachines/      Amazon States Language definitions
    frontend/           Amplify-hosted page
    template.yaml       SAM template for the backend
    amplify.yml         Amplify build settings
    docs/DEPLOY.md      deployment steps and known limits
