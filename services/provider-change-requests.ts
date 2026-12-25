import { api } from './api';
import type { ChangeRequestView } from './change-requests.mjs';

/**
 * A verified partner's requests to change its business name or settlement bank (XAPP-0009). Keystone's team decides each one. The bank
 * details go in once and are never kept on the phone: only the masked form comes back.
 */
export const providerChangeRequests = {
  list: (signal?: AbortSignal) => api.get<ChangeRequestView[]>('/provider/change-requests', { signal }).then(response => {
    if (!Array.isArray(response.data)) throw new Error('Keystone returned an invalid list of change requests.');
    return response.data;
  }),
  requestBusinessName: (body: { newBusinessName: string; reason?: string }) =>
    api.post<ChangeRequestView>('/provider/change-requests/business-name', body).then(response => response.data),
  requestBankAccount: (body: { accountNumber: string; ifsc: string; beneficiaryName: string; reason?: string }) =>
    api.post<ChangeRequestView>('/provider/change-requests/bank-account', body).then(response => response.data),
  cancel: (id: string) => api.post<ChangeRequestView>(`/provider/change-requests/${encodeURIComponent(id)}/cancel`).then(response => response.data),
};
