import type { ProviderSelf } from './provider-profile';
import type { VerificationDocument } from './provider-verification';

/**
 * How many of the five setup steps the backend can show as finished:
 * business name, map location, service areas, approved documents, and a live public profile.
 * Unknown parts count as not finished, never as done.
 */
export function setupProgress(profile: ProviderSelf | null, records: VerificationDocument[] | null, published: boolean | null) {
  const steps = [
    !!profile?.businessName?.trim(),
    !!profile && Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude),
    !!profile?.areas?.length,
    !!records?.length && records.every(r => /APPROVED|VERIFIED/i.test(r.status)),
    published === true,
  ];
  return { done: steps.filter(Boolean).length, total: steps.length };
}
