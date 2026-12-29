# Keystone Partner phone re-test: PR #1 (12 Dec 2026)

Branch `fix/phone-test-2026-12-12`, commit `7e4563eb` ("Fix issues from the phone test: sign-out, auth motion timing, form polish"), re-checked against [the morning's report](phone-test-2026-12-12.md).

## Setup and deviations

| | |
|---|---|
| Phone | Xiaomi POCO M3 (M2010J19CI), Android 12, MIUI 14, dark mode, gesture navigation |
| Build | The debug APK already on the phone (the PR changes no native code or dependencies), JS from Metro over USB (`adb reverse`). Every timing flow ran on the **dev bundle**, and B, E and F were repeated on a **production bundle** (JS dev mode off, minified). |
| Checks | `npm install`, `npm run typecheck` (pass), `npm test` (59/59 pass) |
| **Backend (different from last time)** | The Render dev backend (`keystone-mj7m.onrender.com`) answers every request with **503 "This service has been suspended by its owner."** I ran `keystone-backend` at `d4139d4` (the dev head pulled this morning) locally, on a throwaway in-memory MongoDB, with dummy secrets and no `PASSWORD_RESET_URL`. Requests took 0.1–0.2 s instead of 3–6 s, so the overlay's minimum display time sets the pace. Tap response and tick-to-landing don't depend on the backend. Forgot password returns the same 503 as last time. |
| Timing | `adb shell screenrecord --size 720x1560`, analysed on the real per-frame timestamps (screenrecord only writes a frame when the screen changes). Taps came from a virtual touchscreen (uinput), so "Show taps" draws the dot. Time 0 is the frame where the dot appears. Logo positions were tracked frame by frame. |

## Results

| # | Item | Result | Measured |
|---|---|---|---|
| 1 | Sign out from Business → Welcome | **Pass** (4 of 4: twice on dev, twice on production JS) | No blank screen stuck, no loop, no `Maximum update depth` errors. Welcome slides in after a **~0.4 s blank frame**. Hardware Back on Welcome then leaves the app; the signed-in screens can't be reached. ![](phone-test-2026-12-12-pr1/X-signout.png) |
| 2a | Logo moves the moment you tap | **Much better, not instant** | Launch → Sign in or Join: the logo starts gliding at **0.28 s** (dev) and **0.17–0.19 s** (production), down from 0.45–0.75 s. Back to Launch starts at **0.10 s** (was 0.28–0.33 s) and settles at 0.75 s (design 0.76 s). Submitting Sign in: the logo leaves its slot at about 0.17 s. Submitting Join: see new issue A. ![](phone-test-2026-12-12-pr1/B-signin-open-dev.png) |
| 2b | Tick → dashboard ≈ 0.6 s | **Fail** (improved from 1.9 s) | Tick to logo-starts-landing (Today fades in at the same moment): Sign in **0.83 s** (dev) / **0.86 s** (production); Join **0.97 s** (dev) / **0.80 s** (production). The fixed 2 s timeout is gone; what's left is the 320 ms tick, a 280 ms hold and up to 400 ms waiting for Today's layout (`ui/AuthMotion.tsx`, success branch). ![](phone-test-2026-12-12-pr1/E-signin-tick-landing-prod.png) |
| 3 | Wrong password | **Pass** | Cross at 1.90 s, logo starts back at 2.20 s (design: 0.28 s after the cross), and the banner fades in at **2.28 s while the logo is still flying**. Text: **"Invalid email or password."** (full stop). Scroll-to-top: the Sign in form fits on this screen and doesn't scroll, so it was checked on Join instead, where the form jumps to the top 0.18 s after the tap. ![](phone-test-2026-12-12-pr1/D-wrong-password.png) |
| 4 | Forgot password, server error | **Pass** | 503 from the backend shows **"We couldn't send a reset link right now. Try again in a few minutes."** ![](phone-test-2026-12-12-pr1/H-forgot-password.png) |
| 5 | Remove animations: ring spins, no wrong-title frame | **Pass** | All three system animation scales set to 0 (what Remove animations does on Android 12), then restored to 1.0. The ring spins from 0.12 s; the last ~0.2 s before the reply is choppy (one frame every ~100 ms). The tick and "Welcome back" appear **in the same frame** (0.633 s). "Welcome back" holds **0.47 s** before Today (was ~1.0 s; design ~0.1 s). Sign in opens as a cut at 0.43 s (was 0.65 s). ![](phone-test-2026-12-12-pr1/J-reduced-title-switch.png) |
| 6a | Setup: Portfolio "To do" | **Pass** | Steps 2–5 all show "To do". ![](phone-test-2026-12-12-pr1/I-setup.png) |
| 6b | Launch buttons clear of the gesture bar | **Pass** | Button bottom at y=2246 px (34 dp above the screen edge, was 16 dp), with **67 px (24 dp) clear** above the gesture pill (was ~17 px). The Sign in / Join footers use the same 34 dp. ![](phone-test-2026-12-12-pr1/A-launch.png) |
| 6c | Back button says "Back" | **Pass** | It shows "Back" and TalkBack reads "Back" on Sign in and Join (was "Back to Back"). Setup still reads "Back to Today", which is correct. |

## New issues seen

| | Issue | Details |
|---|---|---|
| **A** | **Join: the logo starts from the top edge of the screen** | With the form scrolled (normal after filling it in), the form jumps to the top, then the logo reappears at **y≈120 px (over the status bar)** instead of its slot (y≈580 px) and flies down to the ring. Seen on dev and production JS. The start position looks like it was measured before the scroll had been applied. ![](phone-test-2026-12-12-pr1/F-join-submit-start-prod.png) |
| **B** | **Success title shows before the tick** | "Welcome back" / "Welcome to Keystone Partner" and the completed ring appear **0.38–0.6 s (dev) and 0.2–0.46 s (production)** before the tick. `setStage(success)`, `outcome.commit()` and the Today mount all happen before the tick animation starts, so mounting Today blocks the JS thread in between (frames are ~100 ms apart there). Starting the tick before committing, or committing after the tick has shown, would close the gap and also shorten 2b. ![](phone-test-2026-12-12-pr1/E-signin-title-vs-tick-dev.png) |
| C | Shadow ghost during Launch → form | The Welcome logo's shadow (the `boxShadow` wrapper in `welcome.tsx`) stays in its old spot as a dark square for the whole glide. ![](phone-test-2026-12-12-pr1/B-signin-land-dev.png) |
| D | "Forgot password?" lingers on Back | On Sign in → Back, the link stays on screen alone for ~250 ms after the rest of the form has gone. ![](phone-test-2026-12-12-pr1/B-back-start-dev.png) |
| E | Launch content snaps away | On Launch → form, the title and buttons disappear in a single frame (~0.2 s) instead of fading. In dev builds only, the Welcome logo also blinks out for ~4 frames (0.10–0.19 s) first; this didn't happen on production JS. |
| F | Sign out shows ~0.4 s of blank screen | Between the dialog closing and Welcome sliding in. |
| G | Today: the Boost card pops in late | Today's content arrives, then ~0.1 s later the Boost card appears and pushes everything below it down. ![](phone-test-2026-12-12-pr1/J-reduced-landing.png) |
| H | New router warning | `unstable_settings.initialRouteName is deprecated. Use unstable_settings.anchor instead.` (from `app/(auth)/_layout.tsx`). It brings back the debug LogBox toast over the Sign in button. The six "No route named …" warnings from last time are gone. |
| I | Google Password Manager auto-saved the test login | During the first Join, a "Password saved" toast appeared without anyone tapping Save. Autofill was turned off for the rest of the test and then restored. |

## Notes

- Test accounts `qa-phone-20261212-f65c24@keystone-qa.test` and `qa-phone-20261212-f4ec28@keystone-qa.test` exist only in the throwaway local database, which was deleted when the run ended. Nothing was written to the Render backend.
- Phone state restored: Show taps off, stay-awake off, Do Not Disturb off (it was on during the run to stop an SMS heads-up from taking taps), autofill service back to Google, animation scales 1.0, the app's JS dev mode back to the default, the virtual touchscreen and helper files removed. The app was left signed out on Welcome.
- Raw videos are in `../phone-test-videos-2026-12-12/pr1/` (outside git). `join-submit.mp4` shows Google's save-password sheet with the phone owner's account.
- No app or backend code was changed.
