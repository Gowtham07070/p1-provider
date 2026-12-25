import { businessDetailsComplete, businessDocumentMissing } from './business-details.mjs';
import type { ProviderSelf } from './provider-profile';
import type { OwnMediaItem } from './provider-portfolio';
import type { VerificationDocument } from './provider-verification';

/** The fewest portfolio photos a partner adds during setup. */
export const MIN_PORTFOLIO_PHOTOS = 6;

export type PortfolioProgress = { added: number; waiting: number; rejected: number; done: boolean };

/**
 * How far the partner is with portfolio photos. A photo counts once it is in the portfolio (uploaded, checked and added), whether or
 * not staff have approved it yet: adding the photos is the partner's part, approving them is Keystone's. Rejected photos do not count.
 * Null when the photos could not be read.
 */
export function portfolioProgress(items: readonly OwnMediaItem[] | null | undefined): PortfolioProgress | null {
  if (!Array.isArray(items)) return null;
  const inPortfolio = items.filter(item => item && item.context === 'VENDOR_PORTFOLIO' && item.state === 'AVAILABLE' && item.attached);
  const rejected = inPortfolio.filter(item => item.moderation?.status === 'REJECTED').length;
  const added = inPortfolio.length - rejected;
  const waiting = inPortfolio.filter(item => item.moderation?.status === 'PENDING').length;
  return { added, waiting, rejected, done: added >= MIN_PORTFOLIO_PHOTOS };
}

/**
 * How many of the five setup steps are finished, the same five the setup checklist shows:
 * business details (name, what you do, years of experience), map location, service areas, portfolio photos, and approved documents,
 * including a business document when the partner's experience requires one.
 * Unknown parts count as not finished, never as done.
 */
export function setupProgress(profile: ProviderSelf | null, records: VerificationDocument[] | null, portfolio: PortfolioProgress | null) {
  const steps = [
    businessDetailsComplete(profile),
    !!profile && Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude),
    !!profile?.areas?.length,
    portfolio?.done === true,
    !!records?.length && records.every(r => /APPROVED|VERIFIED/i.test(r.status)) && !businessDocumentMissing(profile?.yearsInBusiness, records),
  ];
  return { done: steps.filter(Boolean).length, total: steps.length };
}
