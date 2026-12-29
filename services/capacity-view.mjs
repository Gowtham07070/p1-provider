/**
 * How many bookings a partner takes at the same time, for each service it offers. Keystone refuses a customer's booking request for a
 * service with no confirmed setting ("Provider capacity is unconfirmed"), so the partner sets one per service, plus the time it needs
 * before and after each booking (applied to every service).
 */

/** The most bookings at the same time Keystone accepts for one service. */
export const MAX_CAPACITY = 20;

/** Time before (setup) or after (pack-up) each booking, in minutes, with its label. */
export const BUFFER_CHOICES = [[0, 'None'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']];

/** A whole number from 1 to MAX_CAPACITY. */
export function clampCapacity(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(MAX_CAPACITY, Math.max(1, n)) : 1;
}

/** The services the partner offers, from its own profile: one entry per service, named as customers see it. */
export function offeredServices(profile) {
  const seen = new Set();
  const out = [];
  for (const service of Array.isArray(profile?.services) ? profile.services : []) {
    const categoryId = service?.categoryId ?? service?.category?.id;
    if (typeof categoryId !== 'string' || !categoryId || seen.has(categoryId)) continue;
    seen.add(categoryId);
    const name = (typeof service.customName === 'string' && service.customName.trim()) || service.category?.name?.trim() || 'Service';
    out.push({ categoryId, name });
  }
  return out;
}

/** The offered services customers cannot book yet: no confirmed setting for them. */
export function unconfirmedServices(services, policies) {
  const confirmed = new Set((policies ?? []).filter(policy => policy?.confirmed).map(policy => policy.categoryId));
  return (services ?? []).filter(service => !confirmed.has(service.categoryId));
}

/** "Decor", "Decor and Catering", "Decor, Catering and Music". */
export function serviceNames(services) {
  const names = (services ?? []).map(service => service.name);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The form's starting values: each service's saved capacity (1 when none is saved yet), and the setup and pack-up time of the first
 * saved setting (none when nothing is saved). Times not among the choices are kept as they are.
 */
export function capacityDraft(services, policies) {
  const saved = new Map((policies ?? []).map(policy => [policy.categoryId, policy]));
  const first = (policies ?? []).find(policy => policy?.confirmed) ?? null;
  return {
    capacities: Object.fromEntries((services ?? []).map(service => [service.categoryId, clampCapacity(saved.get(service.categoryId)?.capacity ?? 1)])),
    setupBufferMinutes: first?.setupBufferMinutes ?? 0,
    teardownBufferMinutes: first?.teardownBufferMinutes ?? 0,
  };
}

/** What is sent for each service: PUT /bookings/provider/availability, one request per service. */
export function capacityRequests(services, draft) {
  return (services ?? []).map(service => ({
    categoryId: service.categoryId, capacity: clampCapacity(draft.capacities[service.categoryId] ?? 1),
    setupBufferMinutes: draft.setupBufferMinutes, teardownBufferMinutes: draft.teardownBufferMinutes,
  }));
}

/** "1 booking at a time", "3 bookings at the same time". */
export function capacityLabel(capacity) {
  const n = clampCapacity(capacity);
  return n === 1 ? '1 booking at a time' : `${n} bookings at the same time`;
}

/** "None", "1 hour", "90 minutes". */
export function bufferLabel(minutes) {
  const choice = BUFFER_CHOICES.find(([value]) => value === minutes);
  if (choice) return choice[1];
  return minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`;
}
