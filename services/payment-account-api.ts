import { api } from './api';
import type { PaymentAccountStatus } from './payment-account.mjs';

const valid = (data: unknown): data is PaymentAccountStatus => !!data && typeof (data as PaymentAccountStatus).status === 'string'
  && typeof (data as PaymentAccountStatus).canSubmit === 'boolean' && typeof (data as PaymentAccountStatus).canReceiveOnlinePayments === 'boolean';

/** The partner's Razorpay payment account. Nothing sent here is kept on the phone. */
export const paymentAccount = {
  status: async (signal?: AbortSignal) => {
    const { data } = await api.get<PaymentAccountStatus>('/provider/payment-account', { signal });
    if (!valid(data)) throw new Error('Keystone returned an invalid payment account status.');
    return data;
  },
  submit: async (body: Record<string, unknown>) => {
    const { data } = await api.post<PaymentAccountStatus>('/provider/payment-account', body);
    if (!valid(data)) throw new Error('Keystone did not confirm your details were sent.');
    return data;
  },
};
