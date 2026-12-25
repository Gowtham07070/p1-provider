import { api } from './api';
import type { PhoneStatus } from './phone.mjs';

const isStatus = (data: unknown): data is PhoneStatus => !!data && typeof data === 'object' && 'phone' in data && typeof (data as PhoneStatus).smsAvailable === 'boolean';

/**
 * The signed-in partner's phone number (/auth/phone). Confirming it by SMS and changing it need a code; while SMS is off, confirming answers 503
 * SMS_NOT_CONFIGURED and a change of number happens at once, unconfirmed, for Keystone's team to confirm by calling.
 */
export const phoneApi = {
  status: async (signal?: AbortSignal) => {
    const { data } = await api.get<PhoneStatus>('/auth/phone', { signal });
    if (!isStatus(data)) throw new Error('Keystone returned an invalid phone status.');
    return data;
  },
  requestVerification: () => api.post<unknown>('/auth/phone/verification', {}).then(response => response.data),
  confirmVerification: (code: string) => api.post<unknown>('/auth/phone/verification/confirm', { code }).then(response => response.data),
  /** `phone` goes as the partner typed it; Keystone stores the ten-digit form. */
  change: (phone: string, password: string) => api.post<unknown>('/auth/phone/change', { phone, password }).then(response => response.data),
  confirmChange: (code: string) => api.post<unknown>('/auth/phone/change/confirm', { code }).then(response => response.data),
};
