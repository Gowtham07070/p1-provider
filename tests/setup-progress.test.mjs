import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { MIN_PORTFOLIO_PHOTOS, portfolioProgress, setupProgress } = await import('../services/setup-progress.ts');

const photo = (status, extra = {}) => ({ id: `${status}-${Math.random()}`, context: 'VENDOR_PORTFOLIO', state: 'AVAILABLE', attached: true, moderation: { status }, ...extra });
const many = (n, status) => Array.from({ length: n }, () => photo(status));

test('the portfolio step is done once six photos are added, approved or still waiting for approval', () => {
  assert.equal(MIN_PORTFOLIO_PHOTOS, 6);
  assert.deepEqual(portfolioProgress(many(6, 'PENDING')), { added: 6, waiting: 6, rejected: 0, done: true });
  assert.deepEqual(portfolioProgress([...many(4, 'APPROVED'), ...many(2, 'PENDING')]), { added: 6, waiting: 2, rejected: 0, done: true });
  assert.deepEqual(portfolioProgress(many(5, 'PENDING')), { added: 5, waiting: 5, rejected: 0, done: false });
});

test('rejected photos, photos never added to the portfolio and other files do not count', () => {
  const items = [
    ...many(5, 'APPROVED'),
    photo('REJECTED'),
    photo('PENDING', { attached: false }),
    photo('PENDING', { state: 'DELETED' }),
    photo('NOT_REQUIRED', { context: 'VERIFICATION_DOCUMENT' }),
  ];
  assert.deepEqual(portfolioProgress(items), { added: 5, waiting: 0, rejected: 1, done: false });
  assert.equal(portfolioProgress(null), null);
  assert.deepEqual(portfolioProgress([]), { added: 0, waiting: 0, rejected: 0, done: false });
});

test('setup progress counts the five steps the checklist shows, portfolio included', () => {
  const profile = { businessName: 'Lotus Events', latitude: 12.9, longitude: 77.6, areas: [{ pincode: '560001' }] };
  const approved = [{ id: 'd1', providerId: 'p', documentType: 'GST', status: 'VERIFIED' }];
  assert.deepEqual(setupProgress(profile, approved, portfolioProgress(many(6, 'PENDING'))), { done: 5, total: 5 });
  assert.deepEqual(setupProgress(profile, approved, portfolioProgress(many(3, 'PENDING'))), { done: 4, total: 5 });
  assert.deepEqual(setupProgress(profile, [], null), { done: 3, total: 5 });
  assert.deepEqual(setupProgress(null, null, null), { done: 0, total: 5 });
});

test('the setup checklist marks the portfolio step from the partner’s photos instead of always showing To do', async () => {
  const [screen, service] = await Promise.all([
    readFile(new URL('../app/(onboarding)/index.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../services/provider-portfolio.ts', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(screen, /key: 'portfolio'[^\n]*state: profile \? 'todo' : undefined/);
  assert.match(screen, /key: 'portfolio'[^\n]*state: portfolioState\(portfolio\)/);
  assert.match(screen, /providerPortfolio\.photos\(controller\.signal\)\.catch\(\(\) => null\)/);
  assert.match(service, /'\/media\?context=VENDOR_PORTFOLIO&state=AVAILABLE&limit=100'/);
});
