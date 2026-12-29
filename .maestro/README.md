# Partner app UI tests (Maestro)

These tests tap through the real app on an Android emulator on this computer, against a throwaway test backend with its own
database. No phone, no real e-mail or SMS.

## Run them

```sh
scripts/e2e-android.sh                                   # all flows
scripts/e2e-android.sh .maestro/02-request-name-change.yaml   # one flow
E2E_REBUILD=1 scripts/e2e-android.sh                     # after changing native code or app.json
```

The script starts the emulator (`leaf_phone`), the test backend (`npm run e2e:backend` in `../keystone-backend`) and Metro
if they are not already running, runs the flows, and stops what it started. Results (JUnit report, screenshots, logs) go to
`e2e-results/`.

Before running, stop your own `npx expo start` if it is open on port 8081: the script would reuse it, and your Metro points the app
at your own backend, not the test one. (The tests set the address with `EXPO_PUBLIC_E2E_API_BASE_URL`, a name only development
builds read, because in a development build the `.env` files win over `EXPO_PUBLIC_API_BASE_URL`.)

Run the whole set against a **fresh** backend: flow 01 signs up `e2e.partner@example.com`, which only works once per database.
If you started `npm run e2e:backend` yourself, restart it between runs.

## The flows

| Flow | What it checks |
|---|---|
| `01-sign-up-with-email-code.yaml` | A new partner signs up, enters the e-mailed code (always `123456` for the test address) and gets in. |
| `02-request-name-change.yaml` | The verified demo partner asks for a new business name; an administrator approves it through the API; the new name shows. |
| `03-change-phone-number.yaml` | The partner changes the phone number with the password; while SMS is off it waits for Keystone to confirm it. |

Test accounts come from the backend seed: `vendor@keystone.test` (verified partner) and `admin1@keystone.test`, password
`GatherDevPassword!123`.

## Write a new flow

- Open **Maestro Studio** (`maestro studio`) with the emulator running: click elements on the screen and it writes the steps.
- Prefer `id:` (the `testID` on a `Button`, `Field` or `OtpBoxes`) over visible text, so a wording change does not break the test.
- Put steps several flows share in `subflows/`.
