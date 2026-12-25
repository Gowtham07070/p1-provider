import type { LeadInvitation } from './types';

/**
 * The lead invitations this session has already loaded, so the invitation screens slide in fully drawn instead of showing
 * placeholders mid-transition; each screen still refreshes in the background. Tied to one account: a different account (or signing
 * out) empties it, so one partner never sees another's invitations.
 */
let owner: string | null = null;
let list: LeadInvitation[] | undefined;
const byId = new Map<string, LeadInvitation>();

function session(userId: string) {
  if (owner !== userId) { owner = userId; list = undefined; byId.clear(); }
}

export const inviteCache = {
  list(userId: string | undefined): LeadInvitation[] | undefined {
    if (!userId) return undefined;
    session(userId);
    return list;
  },
  setList(userId: string, rows: LeadInvitation[]) {
    session(userId);
    list = rows;
    for (const row of rows) byId.set(row.id, row);
  },
  get(userId: string | undefined, id: string | undefined): LeadInvitation | undefined {
    if (!userId || !id) return undefined;
    session(userId);
    return byId.get(id);
  },
  /** One invitation changed (opened, answered): keep the list in step so going back shows the new state straight away. */
  set(userId: string, item: LeadInvitation) {
    session(userId);
    byId.set(item.id, item);
    if (list) list = list.map(row => (row.id === item.id ? item : row));
  },
  clear() { owner = null; list = undefined; byId.clear(); },
};
