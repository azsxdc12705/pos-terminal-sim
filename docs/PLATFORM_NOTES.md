# Platform Notes: iOS vs Android

Differences found while running the checkout app on the iOS Simulator and the Android Emulator.
Add a row whenever the same step behaves differently on the two platforms.

| Issue | iOS | Android | Notes |
|---|---|---|---|
| Reaching pos-sim on the computer | `http://localhost:4000` works. The simulator shares the computer's network | `localhost` is the emulator itself, so the request fails. Use `http://10.0.2.2:4000` | Set `EXPO_PUBLIC_POS_URL` in `apps/checkout/.env` and restart Expo. A physical phone needs the computer's Wi-Fi IP instead |
