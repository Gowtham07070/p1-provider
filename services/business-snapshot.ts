import { providerPortfolio } from './provider-portfolio';
import { providerProfile } from './provider-profile';
import { providerVerification, type VerificationDocument } from './provider-verification';
import { portfolioProgress, setupProgress } from './setup-progress';

/** Where the partner's business stands: its name, whether it is live, its verification records and setup progress. */
export type BusinessSnapshot = {
  name: string;
  live: boolean | null;
  records: VerificationDocument[] | null;
  progress?: { done: number; total: number };
};

/**
 * One loader for the business overview that Today and the Business tab both show, so the two never disagree and the second one to
 * open already has it. The photo check starts alongside the profile instead of after it. The last result is kept for the signed-in
 * account only, so a tab can show it at once while it refreshes; signing out (or another account) forgets it.
 */
let owner: string | null = null;
let last: BusinessSnapshot | undefined;
let pending: Promise<BusinessSnapshot> | null = null;

function session(userId: string) {
  if (owner !== userId) { owner = userId; last = undefined; pending = null; }
}

export const businessSnapshot = {
  /** The last overview for this account, if one has loaded. */
  cached(userId: string | undefined): BusinessSnapshot | undefined {
    if (!userId) return undefined;
    session(userId);
    return last;
  },
  /**
   * Loads a fresh overview. Two screens asking at once share one request. The request runs to completion even if the screen that
   * asked has gone (its result is kept for the next one); `onName` hears the business name as soon as the profile arrives.
   */
  load(userId: string, onName?: (name: string) => void): Promise<BusinessSnapshot> {
    session(userId);
    if (pending) return pending;
    const photos = providerPortfolio.photos().catch(() => null);
    const request = providerProfile.mine().then(async mine => {
      onName?.(mine.businessName);
      const [live, records, items] = await Promise.all([
        providerVerification.published(mine.id).catch(() => null),
        providerVerification.records(mine.id).catch(() => null),
        photos,
      ]);
      const snapshot: BusinessSnapshot = { name: mine.businessName, live, records, progress: records ? setupProgress(mine, records, portfolioProgress(items)) : undefined };
      if (owner === userId) last = snapshot;
      return snapshot;
    }).finally(() => { if (pending === request) pending = null; });
    pending = request;
    return request;
  },
  clear() { owner = null; last = undefined; pending = null; },
};
