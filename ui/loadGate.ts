/**
 * The timing rules behind skeleton loading, as a pure function so they can be tested without React:
 * - a load that finishes within `delay` never shows a skeleton ('waiting' shows nothing);
 * - once shown, the skeleton stays at least `minimum` ms, so it never blinks;
 * - then the content.
 */
export type LoadPhase = 'waiting' | 'skeleton' | 'content';
export type GateStep = { phase: LoadPhase; after?: { ms: number; phase: LoadPhase } };

export function gateStep(loading: boolean, phase: LoadPhase, shownAt: number | null, now: number, delay: number, minimum: number): GateStep {
  if (loading) return phase === 'skeleton' ? { phase } : { phase: 'waiting', after: { ms: delay, phase: 'skeleton' } };
  if (phase === 'skeleton' && shownAt !== null) {
    const left = minimum - (now - shownAt);
    return left > 0 ? { phase, after: { ms: left, phase: 'content' } } : { phase: 'content' };
  }
  return { phase: 'content' };
}
