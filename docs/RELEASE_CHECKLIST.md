# Release Checklist

Run before tagging a release. Do every app item on both the iOS Simulator and the Android Emulator.

## Build and automated checks

- [ ] CI is green on the release commit
- [ ] `npm ci && npm run typecheck && npm test` passes locally
- [ ] Maestro flows pass on the iOS Simulator (see README, "Running UI tests locally")
- [ ] No open High severity bug in `docs/bugs/`

## Server smoke

- [ ] `npm run dev:sim` starts with no errors
- [ ] Postman collection `docs/pos-sim.postman_collection.json` runs with all tests passing

## App smoke (iOS and Android)

| Check | iOS | Android |
|---|---|---|
| App loads and shows the amount field and Pay | [ ] | [ ] |
| Pay is disabled for an empty amount and for `abc` | [ ] | [ ] |
| Approved payment shows "Payment approved" | [ ] | [ ] |
| Declined payment shows "Payment declined" and Retry | [ ] | [ ] |
| Timeout shows "Payment timed out" and Retry | [ ] | [ ] |
| Cancel while waiting for card shows "Payment canceled" | [ ] | [ ] |
| Disconnect shows "Connection lost", Retry then approves | [ ] | [ ] |
| Stopping the server and tapping Pay shows a connection message | [ ] | [ ] |

## Sign off

- Tested by:
- Date:
- Commit:
- Notes:
