# Test Plan: pos-terminal-sim

## Purpose

Check that the checkout app and the mock POS terminal server handle every payment outcome correctly: approval, decline, timeout, cancel, and losing the connection to the terminal. The main risk in card payments is charging a customer twice or showing the wrong result, so most cases focus on that.

## Scope

- Mock POS server (`packages/pos-sim`): REST API, WebSocket events, request validation, idempotency, cancel rules, test scenarios
- Checkout app (`apps/checkout`): amount entry, Pay, Cancel, Retry, status and error messages, dev-only scenario picker
- Behavior differences between iOS and Android that a cashier would notice

## Out of scope

- Real card networks, real terminals, and PCI compliance
- Authentication and multiple users
- Performance and load testing
- Production builds and app store releases
- Physical devices (only simulators and emulators are used for now)

## Test environments

| Environment | Details |
|---|---|
| Node server | pos-sim on Node 22 or newer, started with `npm run dev:sim`, default step delays (0.5 s card, 1 s processing, 3 s timeout) |
| iOS Simulator | Latest Xcode simulator, Expo Go, server at `http://localhost:4000` |
| Android Emulator | Android Studio emulator, Expo Go, server at `http://10.0.2.2:4000` |
| CI | GitHub Actions on Ubuntu: typecheck, Vitest server tests, Jest component tests |

## Test types

| Type | When | What |
|---|---|---|
| Automated unit and integration | Every push (CI) | State machine, REST API, WebSocket event order, app component tests |
| Smoke | Before every release, about 10 minutes | `docs/RELEASE_CHECKLIST.md` on iOS and Android |
| Regression | Before a release, or after a change to payment logic | All cases in `docs/test-cases.csv`, automated ones first |
| UI flows | Before a release, run locally | Maestro flows in `apps/checkout/.maestro/` on the iOS Simulator |
| Exploratory | After a feature is added, 30 minute sessions | Unusual input, fast repeated taps, server stopped mid-payment, app sent to background. New problems go to `docs/bugs/` |

## Test data

- Amounts: `0.01`, `12.50`, `99999.99` (valid), `0`, `-5`, `12.345`, `abc`, empty (invalid)
- Terminal ID: `terminal-1`
- Scenarios: `approved`, `declined_insufficient_funds`, `declined_card_error`, `timeout`, `disconnect_mid_transaction`

## Entry criteria

- CI is green on the commit under test
- pos-sim starts and responds to `GET /payments/unknown` with 404
- The app loads on the target simulator or emulator

## Exit criteria

- All High priority cases pass on iOS and Android
- No open bug with High severity
- Any failed Medium or Low case has a bug report in `docs/bugs/`
- Release checklist completed and signed off

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Customer charged twice after a retry | High | Idempotency keys, Retry cancels an unconfirmed payment before starting a new one, cases TC-06, TC-12, TC-13 |
| Connection lost and the app shows a wrong final result | High | Disconnect scenario, app treats a closed socket without a final event as "not confirmed", TC-05 |
| Same idempotency key reused with a different amount | High | Open as BUG-001, TC-13 |
| iOS and Android behave differently (networking, keyboard) | Medium | Run smoke tests on both, record differences in `docs/PLATFORM_NOTES.md` |
| The mock server behaves differently from a real terminal | Medium | Keep scenarios simple and documented. Results only show the app handles each outcome, not that a real terminal works the same way |
| Maestro flows are not in CI | Medium | Run them locally before each release (see README) |
