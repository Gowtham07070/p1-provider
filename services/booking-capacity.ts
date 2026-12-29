import { api } from './api';
import { offeredServices, type CapacityPolicy, type CapacityRequest, type OfferedService } from './capacity-view.mjs';

export type CapacitySettings = { canConfigure: boolean; policies: CapacityPolicy[] };

/** How many bookings the partner takes at the same time, per service (see services/capacity-view.mjs). */
export const bookingCapacity = {
  /** The partner's saved settings, and whether it may change them yet (only once Keystone has verified and published the business). */
  mine: async (signal?: AbortSignal): Promise<CapacitySettings> => {
    const result = (await api.get<CapacitySettings>('/bookings/provider/availability', { signal })).data;
    if (!result || typeof result.canConfigure !== 'boolean' || !Array.isArray(result.policies)) throw new Error('Keystone returned invalid booking settings.');
    return result;
  },
  /** The services the partner offers, from its own profile. */
  offered: async (signal?: AbortSignal): Promise<OfferedService[]> =>
    offeredServices((await api.get<{ services?: unknown[] }>('/providers/me/profile', { signal })).data),
  /** Saves one service's setting. */
  save: async (body: CapacityRequest) => {
    const result = (await api.put<{ categoryId?: string | null; capacity?: number }>('/bookings/provider/availability', body)).data;
    if (result?.capacity !== body.capacity) throw new Error('Keystone did not confirm the booking setting.');
    return result;
  },
};
