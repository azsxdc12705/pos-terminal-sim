# pos-terminal-sim

[![CI](https://github.com/azsxdc12705/pos-terminal-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/azsxdc12705/pos-terminal-sim/actions/workflows/ci.yml)

A mock POS (point of sale) terminal server and a one-screen Expo checkout app, built to practice testing payment flows without physical hardware.

## What is in this repo

| Path | What it is |
|---|---|
| `packages/pos-sim` | Mock POS terminal server (Node.js, TypeScript, Fastify, WebSocket, Vitest) |
| `apps/checkout` | One-screen Expo (React Native) checkout app that talks to pos-sim (added later) |
| `docs` | QA documents (see below) |

## Requirements

- Node.js 22.18 or newer (it runs TypeScript files directly) (see `.nvmrc`)
- npm 10 or newer

## Getting started

```bash
nvm use
npm install
npm run typecheck
npm test
```

## Run the mock POS server

```bash
npm run dev:sim
```

The server listens on `http://localhost:4000` (change it with `PORT`).

| Method | Path | What it does |
|---|---|---|
| POST | `/terminals/:terminalId/payments` | Start a payment. Body: `{ amountCents, currency: "USD", idempotencyKey }`. Optional `x-scenario` header |
| GET | `/payments/:paymentId` | Current state of a payment |
| POST | `/payments/:paymentId/cancel` | Cancel a payment that is not final yet (otherwise 409) |
| WS | `/terminals/:terminalId/events` | Stream of JSON events `{ type, paymentId, status, at }` for that terminal |
| POST | `/__control/terminals/:terminalId/scenario` | Test control: `{ scenario, delayMs? }` for later payments on that terminal |

Event order for an approved payment: `card_presented`, `processing`, `approved`. For `disconnect_mid_transaction` the server sends `terminal_disconnected` and closes the socket with code 4000. No final event is sent and the payment stays `processing`.

Scenarios: `approved`, `declined_insufficient_funds`, `declined_card_error`, `timeout`, `disconnect_mid_transaction`.

## Continuous integration

GitHub Actions runs `npm ci`, `npm run typecheck`, and `npm test` on every push and pull request, using the Node version in `.nvmrc`. See `.github/workflows/ci.yml`.

## QA documents

| File | What it is |
|---|---|
| [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) | Scope, environments, test types, entry and exit criteria, risks |
| [`docs/test-cases.csv`](docs/test-cases.csv) | 18 test cases in TestRail-style columns, with links to the automated tests |
| [`docs/BUG_REPORT_TEMPLATE.md`](docs/BUG_REPORT_TEMPLATE.md) | Template for bug reports |
| [`docs/bugs/`](docs/bugs/) | Bug reports |
| [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) | Smoke checklist before a release |
| [`docs/pos-sim.postman_collection.json`](docs/pos-sim.postman_collection.json) | Postman collection with a test script for every request |

Run the Postman collection from the command line while the server is running:

```bash
npx newman run docs/pos-sim.postman_collection.json
```

## How this was built

Built with AI-assisted development (Claude Code). I defined the scenarios, test plan, and acceptance criteria, and reviewed and modified the code.

Changes I made myself:

- TODO: list the changes I made by hand
