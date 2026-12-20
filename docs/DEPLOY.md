# Deploying to AWS

Everything here has been run locally only (tests and the Step Functions simulator).
Nothing in this guide has been verified against a real AWS account yet, so expect to fix small things on the first deploy.

## 1. Backend (Lambda, Step Functions, DynamoDB, API Gateway)

Prerequisites: AWS CLI configured, AWS SAM CLI, Node 20.

    sam validate
    sam build
    sam deploy --guided

`sam deploy` prints an `ApiUrl` output. Keep it for step 2.

What gets created (see `template.yaml`):

- 7 task Lambdas plus 1 API Lambda, all from `src/`
- Two Express Step Functions workflows, from `statemachines/*.asl.json`
  - `SeatingWorkflow`: validate, generate plan, repair if needed, save
  - `RsvpWorkflow`: load saved plan, validate RSVP, apply with minimal moves, repair if needed, save
- A DynamoDB table `PlansTable` (key `planId`)
- An HTTP API: `POST /plans` and `POST /plans/{id}/rsvp`

Quick test after deploying:

    curl -X POST "$API_URL/plans" -H 'content-type: application/json' -d @tests/fixtures/small-request.json

## 2. Frontend (Amplify Hosting)

1. Put the API URL in `frontend/config.js` (`window.SEATING_API_URL = "https://..."`).
2. Push this repo to GitHub/CodeCommit.
3. In the Amplify console choose "Host web app", connect the repo and branch. Amplify reads `amplify.yml`, runs `npm run build` and serves the `frontend/` folder.

With `SEATING_API_URL` left empty the page runs the solver in the browser, so it works as a demo before the backend exists.

## Known limits

- Express workflows cap input and output at 256 KB. 400 guests fits comfortably; thousands would need the plan stored in S3/DynamoDB and passed by reference.
- The API has no authentication. Add a Cognito or IAM authorizer before using real guest data.
- `StartSyncExecution` returns errors as a failed status; the API maps them to HTTP 422.
