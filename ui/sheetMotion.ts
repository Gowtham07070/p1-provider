/**
 * The rules behind the bottom sheet's motion (ui/BottomSheet.tsx), kept free of React and React Native so they can be tested with
 * node --test.
 *
 * The page behind a sheet dims in place (the backdrop fades) while the sheet slides up from below the screen; on the way out the sheet
 * slides back down a little faster and the dimming fades away with it.
 */

/** Opening: the sheet slides in and the backdrop fades in, together, easing out (fast start, gentle stop). */
export const SHEET_OPEN_MS = 280;
/** Closing: quicker than opening and easing in (gentle start, fast finish), so the sheet gets out of the way. */
export const SHEET_CLOSE_MS = 200;

/**
 * How far down the sheet sits when it is out of sight: its own height once measured, so the slide covers exactly the distance it can be
 * seen moving. Before it has been measured, the height of the window, so there is never a frame where it shows in place.
 */
export function offscreenDistance(sheetHeight: number | null | undefined, windowHeight: number): number {
  return sheetHeight != null && sheetHeight > 0 ? Math.ceil(sheetHeight) : Math.max(0, Math.ceil(windowHeight));
}

export type DismissGate = {
  /** True from the first close request on. */
  readonly closing: boolean;
  /**
   * Asks for the sheet to close and, once it has gone, to run `after` (e.g. hand over the picked day). Only the first request counts:
   * it returns true and starts the slide out; any later one (a second tap while the sheet is leaving, the back button) returns false
   * and its `after` is dropped.
   */
  request: (after?: () => void) => boolean;
  /**
   * Called when the slide out has finished: runs the first request's `after`, then `closed` (the owner takes the sheet away; both land
   * in the same render). Runs once; a second call, or one before any request, does nothing and returns false.
   */
  finish: (closed?: () => void) => boolean;
};

export function createDismissGate(): DismissGate {
  let state: 'open' | 'closing' | 'closed' = 'open';
  let pending: (() => void) | undefined;
  return {
    get closing() { return state !== 'open'; },
    request(after) {
      if (state !== 'open') return false;
      state = 'closing';
      pending = after;
      return true;
    },
    finish(closed) {
      if (state !== 'closing') return false;
      state = 'closed';
      const after = pending;
      pending = undefined;
      // The sheet is always taken away, even if handing over the value throws: an invisible sheet left open would block every tap.
      try { after?.(); } finally { closed?.(); }
      return true;
    },
  };
}

/*
 * Swiping the sheet down by its top (the grabber, the title and any header) to close it, as in Maps or the iOS sheets. The finger moves
 * the sheet and lightens the page behind in step; on letting go the sheet either leaves (a swipe is a cancel, like tapping the dimmed
 * page: nothing is handed over) or springs back into place.
 */

/** A move becomes a swipe of the sheet only once it is clearly one: this far down (in dp), and more down than sideways. */
export const SWIPE_START_PX = 6;
/** Let go past this share of its height, the sheet closes. */
export const SWIPE_CLOSE_SHARE = 0.3;
/** Or let go moving down at least this fast (dp per ms, as PanResponder reports it), however short the swipe. */
export const SWIPE_CLOSE_SPEED = 1;
/** Pulled upwards, the sheet gives a little (a third of the pull at first, less and less after) and never more than this. */
export const SWIPE_OVERPULL_PX = 12;
/** The quickest a swipe's close may be, so even a fling short of the edge is seen leaving rather than vanishing. */
export const SWIPE_CLOSE_MIN_MS = 120;
/** How long the dimming takes to come back while a swipe that was let go springs back. */
export const SWIPE_RETURN_MS = 220;
/**
 * The spring back into place: critically damped (damping = 2 * sqrt(stiffness * mass)) and clamped, so the sheet settles quickly and
 * never bounces past its place. The rest thresholds end it once nothing more can be seen moving.
 */
export const SHEET_RETURN_SPRING = Object.freeze({
  stiffness: 520,
  damping: 46,
  mass: 1,
  overshootClamping: true,
  restDisplacementThreshold: 0.5,
  restSpeedThreshold: 0.5,
});

/** Whether a move (from where the finger came down) is a swipe down the sheet should take: mostly vertical, downwards, past the slop. */
export function claimsSwipe(dx: number, dy: number): boolean {
  return dy > SWIPE_START_PX && Math.abs(dy) > Math.abs(dx);
}

/** Where the sheet sits while it is dragged `dy` down from its place: with the finger going down, heavily held back going up. */
export function dragOffset(dy: number): number {
  if (!Number.isFinite(dy)) return 0;
  if (dy >= 0) return dy;
  const pull = -dy;
  return -(SWIPE_OVERPULL_PX * pull) / (pull + 3 * SWIPE_OVERPULL_PX);
}

/** How dim the page behind stays (1 as open, 0 clear) while the sheet is dragged `dy` down: it clears as the sheet goes. */
export function dragScrim(dy: number, sheetHeight: number | null | undefined): number {
  if (sheetHeight == null || !(sheetHeight > 0) || !Number.isFinite(dy)) return 1;
  return Math.min(1, Math.max(0, 1 - dy / sheetHeight));
}

export type SwipeRelease = {
  /** How far down from its place the finger has moved the sheet (dp; negative when pulled up). */
  dy: number;
  /** The finger's speed down when it let go (dp per ms; negative going up). */
  vy: number;
  /** The sheet's height (dp), or 0 / null while it is not known. */
  height: number | null | undefined;
};

/** On letting go: close when pulled past `SWIPE_CLOSE_SHARE` of the height or flung down at `SWIPE_CLOSE_SPEED` or faster, else go back. */
export function releaseDecision({ dy, vy, height }: SwipeRelease): 'close' | 'return' {
  if (Number.isFinite(vy) && vy > SWIPE_CLOSE_SPEED) return 'close';
  if (height != null && height > 0 && Number.isFinite(dy) && dy > SWIPE_CLOSE_SHARE * height) return 'close';
  return 'return';
}

/**
 * How long a swipe's close takes: the rest of the way down, starting at about the finger's speed and slowing off screen (eased out, which
 * starts at twice the average speed), so the sheet carries on from the finger with no stall. Between `SWIPE_CLOSE_MIN_MS` and the
 * normal `SHEET_CLOSE_MS`.
 */
export function swipeCloseMs({ dy, vy, height }: SwipeRelease): number {
  const rest = Math.max(0, (height != null && height > 0 ? height : 0) - Math.max(0, Number.isFinite(dy) ? dy : 0));
  if (!(Number.isFinite(vy) && vy > 0)) return SHEET_CLOSE_MS;
  return Math.round(Math.min(SHEET_CLOSE_MS, Math.max(SWIPE_CLOSE_MIN_MS, (2 * rest) / vy)));
}
