/**
 * The shared-logo hand-off between Welcome and Log in / Create account, kept free of React Native so it can be tested on its own.
 * The screens and the overlay are in ui/AuthMotion.tsx (copied from the customer app's src/auth/logo-motion.mjs).
 *
 * The leaving screen remembers where its logo is on screen; the arriving screen draws its own logo at that spot (as an offset from
 * its own place) and glides it home, so the glide always ends exactly on the arriving logo's real layout position.
 */

/** How long a remembered logo waits for the next screen to pick it up before it is ignored. */
export const LOGO_HANDOFF_MS = 1500;

/**
 * Whether a remembered logo is meant for the screen arriving in `direction`: same direction, recent, and motion not reduced.
 *
 * @param {{ direction: string, at: number } | null | undefined} pending
 * @param {string} direction
 * @param {number} now
 * @param {boolean} reduced
 * @returns {boolean}
 */
export function isFreshArrival(pending, direction, now, reduced) {
  return Boolean(pending && !reduced && pending.direction === direction && now - pending.at < LOGO_HANDOFF_MS);
}

/**
 * Where an arriving logo starts, as an offset from its own place: centre to centre, and the size ratio (the transform scales about
 * the centre). At progress 1 the offset is zero, so the logo ends on its own layout position whatever the start was.
 *
 * @param {{ x: number, y: number, width: number, height: number }} source the leaving logo, on screen
 * @param {{ x: number, y: number, width: number, height: number }} target the arriving logo's own place, on screen
 * @returns {{ dx: number, dy: number, scale: number }}
 */
export function glideOffset(source, target) {
  return {
    dx: source.x + source.width / 2 - target.x - target.width / 2,
    dy: source.y + source.height / 2 - target.y - target.height / 2,
    scale: source.width / target.width,
  };
}

/**
 * Whether two start offsets draw the logo in the same place (under half a point apart). Keeping the first one avoids building new
 * animated nodes for the same glide: React Native resets a natively animated view for a frame when its nodes are replaced.
 *
 * @param {{ dx: number, dy: number, scale: number } | null | undefined} a
 * @param {{ dx: number, dy: number, scale: number } | null | undefined} b
 * @returns {boolean}
 */
export function sameOffset(a, b) {
  return Boolean(a && b) && Math.abs(a.dx - b.dx) < 0.5 && Math.abs(a.dy - b.dy) < 0.5 && Math.abs(a.scale - b.scale) < 0.001;
}

/**
 * A screen rectangle in the coordinates of a view whose top-left corner is at `origin` on screen.
 *
 * @param {{ x: number, y: number, width: number, height: number }} rect
 * @param {{ x: number, y: number }} origin
 */
export function localRect(rect, origin) {
  return { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height };
}

/**
 * The translate and scale for a `size`-point copy of the logo drawn at the top-left of the view at `origin`, so that it covers `rect`.
 *
 * @param {{ x: number, y: number, width: number, height: number }} rect on screen
 * @param {{ x: number, y: number }} origin the copy's view, on screen
 * @param {number} size the copy's own size
 * @returns {{ x: number, y: number, scale: number }}
 */
export function copyPlacement(rect, origin, size) {
  return { x: rect.x - origin.x + rect.width / 2 - size / 2, y: rect.y - origin.y + rect.height / 2 - size / 2, scale: rect.width / size };
}
