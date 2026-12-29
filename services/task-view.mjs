/**
 * How the Tasks screen sorts and describes the partner's event tasks. Kept free of React Native so it can be unit tested.
 */

/** Stages in the order a partner works them: blocked first, then in progress, to do, done, cancelled. */
export const TASK_STAGES = [
  ['BLOCKED', 'Blocked', ['BLOCKED']],
  ['DOING', 'In progress', ['IN_PROGRESS']],
  ['TODO', 'To do', ['PENDING']],
  ['DONE', 'Done', ['COMPLETED']],
  ['CANCELLED', 'Cancelled', ['CANCELLED']],
];
export function taskStage(status) {
  return TASK_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'TODO';
}
export const TASK_FILTERS = [['ALL', 'All'], ...TASK_STAGES.map(([key, label]) => [key, label])];

const STATUS = { PENDING: ['To do', 'neutral'], IN_PROGRESS: ['In progress', 'brand'], BLOCKED: ['Blocked', 'bad'], COMPLETED: ['Done', 'ok'], CANCELLED: ['Cancelled', 'neutral'] };
export function taskStatus(status) {
  return STATUS[status] ?? [String(status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

const startOfDay = at => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
/**
 * When it is due, in words, and whether that is a worry: "Overdue (was due 3 Jan)", "Due today, 6:00 pm", "Due tomorrow",
 * "Due Sat 9 Jan", "No deadline". Done tasks say when they were done; cancelled ones say nothing.
 */
export function taskDue(task, now = new Date()) {
  if (task?.status === 'CANCELLED') return { text: '', tone: 'neutral' };
  if (task?.status === 'COMPLETED') {
    const done = new Date(task.completedAt ?? '');
    return { text: Number.isNaN(done.getTime()) ? 'Done' : `Done ${done.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`, tone: 'neutral' };
  }
  const due = new Date(task?.dueAt ?? '');
  if (Number.isNaN(due.getTime())) return { text: 'No deadline', tone: 'neutral' };
  const days = Math.round((startOfDay(due) - startOfDay(now)) / 86_400_000);
  const day = due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (due.getTime() < now.getTime()) return { text: `Overdue (was due ${day})`, tone: 'bad' };
  if (days === 0) return { text: `Due today, ${due.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`, tone: 'warn' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'warn' };
  return { text: `Due ${due.toLocaleDateString('en-IN', { weekday: 'short' })} ${day}`, tone: 'neutral' };
}

/**
 * The due date to send for a day picked from the calendar (YYYY-MM-DD): the last moment of that day in the phone's time zone, as an ISO
 * instant (in India, 30 Dec becomes 2026-12-30T18:29:59.999Z). So the task reads "Due today, 11:59 pm" all through that day and turns
 * overdue only after midnight. A bare day would be read as midnight UTC, 5:30 am in India, and show as overdue on the due day itself.
 * Null when no real day is picked (the task then has no deadline).
 */
export function taskDueAt(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!m) return null;
  const [year, month, date] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const at = new Date(year, month, date, 23, 59, 59, 999);
  return at.getFullYear() === year && at.getMonth() === month && at.getDate() === date ? at.toISOString() : null;
}

/** How many tasks sit in each filter. */
export function taskCounts(rows) {
  const counts = Object.fromEntries(TASK_FILTERS.map(([key]) => [key, 0]));
  for (const row of rows ?? []) { counts.ALL += 1; counts[taskStage(row?.task?.status)] += 1; }
  return counts;
}

/** Stage sections in order, leaving out empty ones: open tasks soonest deadline first (no deadline last); done ones latest first. */
export function taskSections(rows) {
  const due = row => { const at = Date.parse(row?.task?.dueAt ?? ''); return Number.isNaN(at) ? Number.MAX_SAFE_INTEGER : at; };
  const done = row => Date.parse(row?.task?.completedAt ?? '') || 0;
  return TASK_STAGES.map(([key, label]) => ({
    key, label,
    rows: (rows ?? []).filter(row => taskStage(row?.task?.status) === key).sort((a, b) => (key === 'DONE' ? done(b) - done(a) : due(a) - due(b))),
  })).filter(section => section.rows.length);
}

/** Does a task match the search text (task, details, event, city or status)? */
export function taskMatches(row, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [row?.task?.title, row?.task?.description, row?.event?.name, row?.event?.city, taskStatus(row?.task?.status)[0]]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}
