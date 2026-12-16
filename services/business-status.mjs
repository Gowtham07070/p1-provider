/** The partner's listing status in one word and a colour, for the Business tab's summary. Unknown parts show as "Checking". */
export function businessStatus({ live, records }) {
  if (live === true) return ['Live', 'ok'];
  if (!Array.isArray(records)) return ['Checking', 'neutral'];
  const statuses = records.map(r => String(r?.status ?? '').toUpperCase());
  if (statuses.some(s => ['REJECTED', 'DECLINED', 'SUSPENDED'].includes(s))) return ['Fix documents', 'bad'];
  if (statuses.some(s => ['PENDING', 'IN_REVIEW', 'SUBMITTED'].includes(s))) return ['In review', 'warn'];
  if (!statuses.length) return ['Not verified', 'neutral'];
  return ['Not live yet', 'neutral'];
}
