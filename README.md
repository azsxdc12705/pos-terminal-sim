# pos-terminal-sim

[![CI](https://github.com/azsxdc12705/pos-terminal-sim/actions/workflows/ci.yml/badge.svg)](https://github.com/azsxdc12705/pos-terminal-sim/actions/workflows/ci.yml)

A mock POS (point of sale) terminal server and a one-screen Expo checkout app, built to practice testing payment flows without physical hardware.

## What is in this repo

| Path | What it is |
|---|---|
| `packages/pos-sim` | Mock POS terminal server (Node.js, TypeScript, Fastify, WebSocket, Vitest) |
| `apps/checkout` | One-screen Expo (React Native) checkout app that talks to pos-sim |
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

| Tests | Runner | Location |
|---|---|---|
| Server state machine, REST API, WebSocket events | Vitest | `packages/pos-sim/test/` |
| App amount parsing, screen state rules, screen components (posClient mocked) | Jest with jest-expo and React Native Testing Library | `apps/checkout/__tests__/` |

Run only one side with `npm test -w pos-sim` or `npm test -w checkout`.

## Run the checkout app

Start the server first (`npm run dev:sim`), then in a second terminal:

```bash
npm run dev:app
```

Press `i` for the iOS Simulator or `a` for the Android Emulator. The app opens in Expo Go.

The app finds the server through `EXPO_PUBLIC_POS_URL` (default `http://localhost:4000`). To change it, copy `apps/checkout/.env.example` to `apps/checkout/.env` and restart Expo.

| Where the app runs | `EXPO_PUBLIC_POS_URL` |
|---|---|
| iOS Simulator | `http://localhost:4000` |
| Android Emulator | `http://10.0.2.2:4000` (inside the emulator, `localhost` is the emulator itself. `10.0.2.2` is your computer) |
| Physical phone | `http://<your computer's Wi-Fi IP>:4000` |

What the screen does:

- Pay is enabled only for a valid amount (more than 0, at most 2 decimals, at most $99,999.99).
- The status text follows the WebSocket events: Waiting for card, Processing payment, then the result.
- Cancel is shown while a payment is in progress.
- Retry is shown after a decline, timeout, lost connection, or a failed start. Retry after a failed start sends the same idempotency key, so a request that did reach the server is not charged twice. Retry after a lost connection cancels the unconfirmed payment first.
- A dev-only scenario picker (not included in production builds) sends the `x-scenario` header, so manual and UI tests get the same result every time.

The networking code is in `apps/checkout/src/posClient.ts`, separate from the UI.

## Running UI tests locally (Maestro)

The Maestro flows in `apps/checkout/.maestro/` drive the real app in Expo Go against the real pos-sim server. Each flow picks its scenario in the dev-only picker, so the result is the same every run.

| Flow | Checks |
|---|---|
| `approved.yaml` | Approved payment, no Cancel or Retry at the end |
| `declined.yaml` | Decline message and Retry, then Retry with a good card is approved |
| `timeout.yaml` | Timeout message and Retry |
| `disconnect.yaml` | Connection lost, Pay blocked, Retry cancels the unconfirmed payment and the new one is approved |

Shared steps live in `apps/checkout/.maestro/subflows/`. Maestro only runs the top-level files of a folder, so the subflows do not run as tests on their own.

You need macOS with Xcode and an iOS Simulator, Java 17 or newer, and the Maestro CLI:

```bash
curl -fsSL "https://get.maestro.mobile.dev" | bash
```

Then use three terminals, all in the repository root.

1. Start the mock server:

   ```bash
   npm run dev:sim
   ```

2. Start Expo and open the app on the iOS Simulator (press `i`). Wait until the checkout screen shows:

   ```bash
   npm run dev:app
   ```

3. Run all flows:

   ```bash
   npm run test:ui
   ```

   Or one flow:

   ```bash
   maestro test apps/checkout/.maestro/approved.yaml
   ```

On the Android Emulator, Expo Go has a different app ID and the emulator reaches your computer through `10.0.2.2`:

```bash
maestro test -e APP_ID=host.exp.exponent -e EXPO_URL=exp://10.0.2.2:8081 apps/checkout/.maestro
```

The app must also use `EXPO_PUBLIC_POS_URL=http://10.0.2.2:4000` there (see "Run the checkout app").

### Why Maestro is not in CI

The flows need a booted iOS Simulator or Android Emulator with Expo Go, plus the Expo dev server and pos-sim running next to it. That means a macOS runner (slow and more expensive on GitHub Actions) or an emulator setup on Linux, which is more setup than this project is about. CI covers the same behavior at lower levels instead: the server tests (Vitest) and the component tests with a mocked network (Jest). The Maestro flows run locally before a release, as listed in `docs/RELEASE_CHECKLIST.md`. A next step would be Maestro Cloud or an EAS Workflow with a development build.

## QA documents

| File | What it is |
|---|---|
| [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) | Scope, environments, test types, entry and exit criteria, risks |
| [`docs/test-cases.csv`](docs/test-cases.csv) | 18 test cases in TestRail-style columns, with links to the automated tests |
| [`docs/BUG_REPORT_TEMPLATE.md`](docs/BUG_REPORT_TEMPLATE.md) | Template for bug reports |
| [`docs/bugs/`](docs/bugs/) | Bug reports |
| [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) | Smoke checklist before a release |
| [`docs/PLATFORM_NOTES.md`](docs/PLATFORM_NOTES.md) | Differences between iOS and Android found while testing |
| [`docs/pos-sim.postman_collection.json`](docs/pos-sim.postman_collection.json) | Postman collection with a test script for every request |

Run the Postman collection from the command line while the server is running:

```bash
npx newman run docs/pos-sim.postman_collection.json
```

## How this was built

Built with AI-assisted development (Claude Code). I defined the scenarios, test plan, and acceptance criteria, and reviewed and modified the code.

Changes I made myself:

- TODO: list the changes I made by hand
