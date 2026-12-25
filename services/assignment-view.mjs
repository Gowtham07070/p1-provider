/**
 * How the Assignments screen sorts and describes the partner's event work. Kept free of React Native so it can be unit tested.
 */

/** Stages: offers waiting for an answer, work accepted, work completed, and offers or work that ended. */
export const ASSIGNMENT_STAGES = [
  ['ACTION', 'Needs your answer', ['PENDING', 'ASSIGNED']],
  ['ACCEPTED', 'Accepted', ['ACCEPTED']],
  ['DONE', 'Completed', ['COMPLETED']],
  ['CLOSED', 'Closed', ['REJECTED', 'REPLACED', 'CANCELLED']],
];
export function assignmentStage(status) {
  return ASSIGNMENT_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'ACCEPTED';
}
export const ASSIGNMENT_FILTERS = [['ALL', 'All'], ...ASSIGNMENT_STAGES.map(([key, label]) => [key, label])];

/** The status as a partner reads it, with the tag colour. */
const STATUS = {
  PENDING: ['New offer', 'warn'], ASSIGNED: ['Waiting for your answer', 'warn'], ACCEPTED: ['Accepted', 'ok'], COMPLETED: ['Completed', 'neutral'],
  REJECTED: ['You declined', 'neutral'], REPLACED: ['Given to another partner', 'neutral'], CANCELLED: ['Cancelled', 'neutral'],
};
export function assignmentStatus(status) {
  return STATUS[status] ?? [String(status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

/** What the partner does at the event: the service, or their role. */
export function assignmentJob(item) {
  const title = item?.eventService?.title?.trim();
  if (title) return title;
  return item?.role === 'LEAD_EVENT_MANAGER' ? 'Lead event manager' : 'Service partner';
}

/** How many assignments sit in each filter. */
export function assignmentCounts(rows) {
  const counts = Object.fromEntries(ASSIGNMENT_FILTERS.map(([key]) => [key, 0]));
  for (const row of rows ?? []) { counts.ALL += 1; counts[assignmentStage(row?.status)] += 1; }
  return counts;
}

const eventTime = row => { const at = Date.parse(row?.event?.eventDate ?? ''); return Number.isNaN(at) ? null : at; };
/** Stage sections in order, leaving out empty ones: open stages soonest event first (undated last); completed and closed latest first. */
export function assignmentSections(rows) {
  return ASSIGNMENT_STAGES.map(([key, label]) => {
    const newestFirst = key === 'DONE' || key === 'CLOSED';
    const items = (rows ?? []).filter(row => assignmentStage(row?.status) === key).sort((a, b) => {
      const [x, y] = [eventTime(a), eventTime(b)];
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return newestFirst ? y - x : x - y;
    });
    return { key, label, rows: items };
  }).filter(section => section.rows.length);
}

/** Does an assignment match the search text (event, city, job, details or status)? */
export function assignmentMatches(item, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [item?.event?.name, item?.event?.city, assignmentJob(item), item?.eventService?.description, assignmentStatus(item?.status)[0]]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}
