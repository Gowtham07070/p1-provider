# Keystone Partner phone test (12 Dec 2026)

Commit `bef7a6a1` on `dev` ("Partner app: match v2 design auth motion, Today boost card and setup"), compared with `Keystone-Partner-Design-v2.html`.

## Setup

| | |
|---|---|
| Phone | Xiaomi POCO M3 (M2010J19CI), Android 12 (API 31), MIUI 14 (V140), 1080 × 2340 at 440 dpi (about 393 × 851 dp), dark mode, gesture navigation |
| Build | Debug build from `npx expo run:android --device`, Metro in dev mode. B was repeated with a production JS bundle (`expo start --no-dev --minify`, same APK) to rule out dev-mode overhead. No app code was changed. |
| Backend | `EXPO_PUBLIC_API_BASE_URL=https://keystone-mj7m.onrender.com/api/v1` from `.env`. A warm `/health` took 1.3–2.4 s, and the first login call took 23 s (cold start). |
| Checks | `npm ci`, `npm run typecheck` (pass), `npm test` (59/59 pass) |
| Design reference | Chrome 158 (headless), design page switched to dark appearance to match the phone, captured at 2.75× so one design phone is 1072 × 2321 px, about the same as the phone's 1080 × 2340. Animations ran at 0.1× (CDP playback rate, `setTimeout` stretched 10×) so each frame lands within 4 ms of its target time. "Preview result" was set to Success or Server error as needed. |
| Phone timing | `adb shell screenrecord --size 720x1560` (at the native size it falls back to a squashed 720 × 1280), converted to constant 60 fps. "Show taps" was on, so time 0 is the frame where the tap dot appears. Frames were scaled to 1080 × 2340. |

In every picture, the **top row is the phone and the bottom row is the design**. Grey cells mean there is no matching frame. In D, E and F the phone has to wait for the server and the design doesn't, so each of those flows has two strips: one at the exact requested times, and one aligned to the moment the server replied. Frames that showed Google's "Save password?" sheet have the phone owner's account line blacked out.

## Results

| Flow | Result | What differs from the design | Frames |
|---|---|---|---|
| **A** Launch | **Pass** | The logo, the title "Grow your event business" (on two lines, as in the design), both trust lines and both buttons are correct, and there is **no paragraph** under the title. The only difference is that the buttons sit lower: the gap above the gesture bar is about half the design's. | ![A](phone-test-2026-12-12/A-launch.jpg) |
| **B** Sign in and back | **Fail** (forward) | **Forward:** nothing moves for **0.75 s** after the tap on first open and **0.45–0.48 s** after that. A production JS bundle gives the same numbers (0.72 s / 0.48 s), so this is not debug overhead. When the form finally appears, the logo is already about halfway to its slot, so you see a jump and only the last ~0.35 s of the glide. The header and fields finish fading in at about **1.2–1.45 s** (design: 0.78 s). On first open there's also one broken frame at 0.76 s where the "Become a partner" button draws blank. **Back:** starts **0.28–0.33 s** late, then glides home cleanly and settles at about 0.88 s (design: 0.76 s). | ![B fwd](phone-test-2026-12-12/B-forward.jpg) ![B fwd prod](phone-test-2026-12-12/B-forward-production-js.jpg) ![B back](phone-test-2026-12-12/B-back.jpg) |
| **C** Become a partner and back | **Fail** (forward) | Same as B: no response until about 0.7 s, then the logo is already near its slot, with the motion done by 1.25 s. Back starts about 0.25 s late, then is clean. The Join form layout, text, fields and "Partner terms" line match the design. | ![C fwd](phone-test-2026-12-12/C-forward.jpg) ![C back](phone-test-2026-12-12/C-back.jpg) ![C form](phone-test-2026-12-12/C-join-still.jpg) |
| **D** Wrong password | **Pass, with differences** | The ring, red cross, "Sign-in unsuccessful / Returning to your form…", the logo returning to the form, and the banner under the logo all match the design. Differences: (1) the tap gets no response for about 0.45 s; (2) the banner appears only after the logo has landed (about 1 s after the cross), while the design shows it as the logo starts back; (3) the banner shows the server's text, "Invalid email or password" (no full stop), instead of the design's "Something went wrong. Check your details or connection and try again." The request took about 3.4 s. | ![D strict](phone-test-2026-12-12/D-strict.jpg) ![D aligned](phone-test-2026-12-12/D-aligned.jpg) |
| **E** Sign in, real account | **Fail** (timing) | The ring, then the tick with "Welcome back / You're securely signed in.", then the logo gliding into the Today header while Today fades in: all present and landing in the right place. But: (1) the tap gets no response for about 0.47 s; (2) **the pause between the tick and the landing is about 1.9 s instead of 0.6 s.** That matches the 2 s fallback in `settled('brand', 2000)` (`ui/AuthMotion.tsx:95-105, 167, 177`), so the Today logo never reports a stable position and the motion goes ahead only when the timeout gives up; (3) Today arrives in its loading-placeholder state (slow dev backend), where the design shows content; (4) Google's "Save password?" sheet covers the bottom half from about 6.45 s, during the tick and the landing. The request took about 5.6 s. | ![E strict](phone-test-2026-12-12/E-strict.jpg) ![E aligned](phone-test-2026-12-12/E-aligned.jpg) |
| **F** Become a partner, new email | **Fail** (first try), **pass with E's timing problem** (second try) | **First try:** the request ran past the app's **15 s axios timeout** (`services/api.ts:7`) while Render was cold. The app played the failure path and showed "We couldn't create your partner account. Check your connection and try again.", and no account was created. The same request sent directly a minute later returned 201 in 6.3 s. **Second try** (new email and phone): "Creating your partner account / Preparing your business setup…", then the tick with "Welcome to Keystone Partner / Let's set up your business.", landing on Today with "1 of 5 steps complete". It has the same ~0.5 s late start and the same **~1.9 s pause** before landing as E, and the save-password sheet appears over it. The design also scrolls the form to the top before the logo moves; the app doesn't, so with a scrolled form the logo flies in from above the screen. | ![F strict](phone-test-2026-12-12/F-strict.jpg) ![F aligned](phone-test-2026-12-12/F-aligned.jpg) |
| **G** Join validation | **Pass** | All four messages match the design word for word, show under the logo, and move focus to the right field: "Enter your full name, including at least one letter.", "Enter a valid 10-digit Indian mobile number.", "Password must be 8–128 characters long.", "Passwords do not match." Note, which applies to the design too: for the password cases the form scrolls to the field, so the banner under the logo is off screen. | ![G](phone-test-2026-12-12/G-validation.jpg) |
| **H** Forgot password | **Fail** (backend) | It stays on the same screen and shows the result under the logo, as designed, but the text is **"Password recovery is not configured."** The dev backend answers `POST /auth/forgot-password` with **503**, because `PASSWORD_RESET_URL` is not set (`keystone-backend/src/modules/auth/mongo-auth.service.ts:358-366`). The app also shows the raw 503 text, where for other non-4xx errors it uses a friendly generic line (`app/(auth)/login.tsx:50`). Design text: "If a partner account uses this email, we've sent a password-reset link." | ![H](phone-test-2026-12-12/H-reset.jpg) |
| **I** Today → Setup | **Pass, with differences** | The "Boost your visibility" card shows "1 of 5 steps complete" and opens Set up your business, which has the 5-segment progress bar, "1 of 5 done" and 5 numbered steps. Business details has **no starting-price field**. Differences: (1) Business details has no **Years in business** field (the design has one); (2) Portfolio (step 4) has no "To do" tag, while steps 2, 3 and 5 do; (3) the Today header has no notification bell (the design shows one with a red dot). | ![I](phone-test-2026-12-12/I-today-setup.jpg) |
| **J** Remove animations | **Pass** | Turned on by setting the three system animation scales to 0 over adb, which is what Accessibility › Remove animations does on Android 12; restored to 1.0 afterwards. **B:** skips straight to the finished Sign in screen, about 0.65 s after the tap (the design is instant). **E:** never gets stuck. The overlay cuts in, the tick and "Welcome back" appear when the request returns, and Today follows. Small issues: the ring doesn't spin, so nothing moves during a 5 s request; one frame shows the tick with the "Signing you in" title; and "Welcome back" stays up about 1.0 s before Today appears (the design waits about 0.1 s). | ![J B](phone-test-2026-12-12/J-B.jpg) ![J E](phone-test-2026-12-12/J-E.jpg) |

### Not on the list, but found while testing

| Issue | Details |
|---|---|
| **Sign out leaves a blank screen (infinite render loop)** | Business › Sign out › SIGN OUT gives a blank screen and repeated `Maximum update depth exceeded` errors (one every ~2.3 s) from expo-router's `useNavigationTreeReducer`. The app has to be force-stopped. **It reproduced both times (2 of 2).** Likely area: the root `Stack.Protected guard={!user}` / `guard={!!user}` in `app/_layout.tsx` working against the `<Redirect>`s in `app/index.tsx` and `app/(auth)/_layout.tsx` when `user` becomes null. Not confirmed. ![sign out](phone-test-2026-12-12/X-signout-loop.jpg) |
| Accessibility label | The Back control on Sign in and Become a partner is read as "Back to Back", because the label is built as "Back to" plus the back text, which is "Back" on these screens. Elsewhere it reads correctly ("Back to Today", "Back to Setup"). |
| Router warnings | On every start: `No route named "assignments" / "bookings" / "enquiries" / "events" / "quotations" / "conversations" exists`, from `Stack.Screen` names in `app/_layout.tsx`. They also put a LogBox toast over the Sign in button in debug builds. |

### Timing summary (seconds after the tap)

| | Design | Phone |
|---|---|---|
| Launch → form: first visible change | 0.00 | 0.75 first open, 0.45–0.48 after (production JS: 0.72 / 0.48) |
| Launch → form: header and fields fully in | 0.78 | about 1.2–1.45 |
| Form → Launch: first change / settled | 0.00 / 0.76 | 0.28–0.33 / about 0.87–0.88 |
| Submit → overlay first change | 0.00 | 0.47–0.60 |
| Tick → logo starts landing | 0.60 | about 1.9 (E and F) |
| Cross → logo starts returning | 0.28 | about 0.25 (matches) |

## Fixes, most visible first

1. **Sign out leaves a blank, broken screen** (render loop). Every partner who signs out hits it. Look at `Stack.Protected` versus the `Redirect`s in `app/_layout.tsx`, `app/index.tsx` and `app/(auth)/_layout.tsx`.
2. **About 1.9 s hold after the tick** before the logo lands in Today (E, F, and about 1 s with reduced motion). `settled('brand', 2000)` in `ui/AuthMotion.tsx` never settles. Measure the brand-bar logo once Today has laid out (or use its known position) and keep the hold at the design's 0.6 s.
3. **Taps feel dead for 0.45–0.75 s, and the Launch ↔ form glide is mostly hidden** (B, C, and the start of D/E/F/J). The glide starts in the destination screen's mount effect (`components/auth/AuthForm.tsx:13`, `useLogoArrival`) before that screen is drawn. Starting the flight in the always-mounted `AuthMotionProvider` overlay at the moment of the tap would make the response instant. Also fix the one blank-button frame on first open.
4. **Become a partner can fail on a slow or cold backend.** The 15 s axios timeout (`services/api.ts:7`) cut off a register that the server would have completed. Consider a longer timeout for `/auth/register` and `/auth/login`.
5. **Forgot password doesn't work on dev.** Set `PASSWORD_RESET_URL` on the dev backend. In the app, show a neutral message for 5xx instead of the raw server text (`app/(auth)/login.tsx:50`).
6. **Business details is missing "Years in business"** (the design has it; it may need a backend field).
7. **The form isn't scrolled to the top before the submit motion**, so the logo flies in from off screen when the form is scrolled (F). The design does `scrollTop = 0` first.
8. **The error banner appears late in D.** Show it when the logo starts back, as the design does.
9. **The Today header has no notification bell, and Portfolio has no "To do" tag** in Set up your business.
10. **Reduced motion:** the ring is static, with nothing moving during long requests; there's one frame showing the tick with the wrong title; and the hold on "Welcome back" is about 1 s.
11. **Google's "Save password?" sheet covers the success motion** on Android (E, F). Low priority; it comes from the OS, but it hides the landing.
12. **Launch buttons sit closer to the gesture bar** than in the design.
13. Small: the "Back to Back" accessibility label, the router warnings for missing routes, and the server error text without a full stop.

## Notes

- Test accounts created on the dev backend: `qa-phone-20261212-c962b0@keystone-qa.test` (created by a direct `POST /auth/register` after the in-app attempt timed out; used for D, E, H and J) and `qa-phone-20261212-754b58@keystone-qa.test` (created in the app, flow F). Both use undeliverable `.test` addresses. Passwords are not in this report.
- Uncommitted local changes in this repo (to `register.tsx`, `dashboard.tsx` and `eas.json`) were stashed before `git pull`: `stash@{0}: local WIP before phone-test 2026-12-12`.
- Raw videos are in `../phone-test-videos-2026-12-12/` next to this repo, outside git. The E, F and J-E videos show the phone owner's Google account in the save-password sheet.
- The app's data on the phone was cleared once (to get back to Launch without hitting the sign-out bug). "Show taps", stay-awake and the animation scales are back to their original values.
