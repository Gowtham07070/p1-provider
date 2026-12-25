import { api } from './api';
import { providerEventPaths } from './event-workflow';
export { allowedTaskTransitions } from './event-workflow';

export type EventStatus = 'DRAFT' | 'QUOTATION_PENDING' | 'QUOTATION_SENT' | 'CONFIRMED' | 'PLANNING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type AssignmentStatus = 'PENDING' | 'ASSIGNED' | 'ACCEPTED' | 'REJECTED' | 'REPLACED' | 'COMPLETED' | 'CANCELLED';
export type AssignmentRole = 'LEAD_EVENT_MANAGER' | 'SERVICE_PROVIDER';
export type EventServiceStatus = 'PENDING' | 'QUOTED' | 'APPROVED' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED' | 'CANCELLED';
export type TimelineStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface EventService {
  id: string;
  title: string;
  description?: string | null;
  status: EventServiceStatus;
  sortOrder: number;
}

export interface ProviderEvent {
  id: string;
  name: string;
  eventDate?: string | null;
  city: string;
  locality?: string | null;
  venue?: string | null;
  guestCount?: number | null;
  status: EventStatus;
  services?: EventService[];
  assignments?: EventAssignment[];
  timeline?: EventMilestone[];
}

export interface AssignmentHistoryEntry {
  id: string;
  previousStatus?: AssignmentStatus | null;
  nextStatus: AssignmentStatus;
  createdAt: string;
  note?: string | null;
}

export interface EventAssignment {
  id: string;
  eventId: string;
  providerId?: string;
  eventServiceId?: string | null;
  role: AssignmentRole;
  status: AssignmentStatus;
  assignedAt: string;
  respondedAt?: string | null;
  responseNote?: string | null;
  eventService?: EventService | null;
  history?: AssignmentHistoryEntry[];
  provider?: { id: string; businessName: string };
}

/** Minimal provider-owned offer projection; never contains customer or operational-private fields. */
export interface ProviderAssignment extends Omit<EventAssignment, 'providerId' | 'respondedAt' | 'responseNote' | 'history' | 'provider' | 'eventService'> {
  createdAt: string;
  event?: Pick<ProviderEvent, 'id' | 'name' | 'eventDate' | 'city'> | null;
  eventService?: Pick<EventService, 'id' | 'title' | 'description'> | null;
  history: Array<Pick<AssignmentHistoryEntry, 'id' | 'previousStatus' | 'nextStatus' | 'createdAt'>>;
}

export interface EventTaskHistoryEntry {
  id: string;
  previousStatus?: TaskStatus | null;
  nextStatus: TaskStatus;
  createdAt: string;
  note?: string | null;
}

export interface EventTask {
  id: string;
  eventId: string;
  assignmentId: string;
  title: string;
  description?: string | null;
  dueAt?: string | null;
  status: TaskStatus;
  completedAt?: string | null;
  createdAt: string;
  history: EventTaskHistoryEntry[];
}

export interface EventMilestone {
  id: string;
  title: string;
  description?: string | null;
  status: TimelineStatus;
  occurredAt?: string | null;
  sortOrder: number;
}

export interface Page<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

type RequestConfig = { signal?: AbortSignal };
const result = <T>(response: { data: T }) => response.data;

/** Typed wrappers over the existing backend /events contract; authorization remains server-enforced. */
export const eventApi = {
  list: (page = 1, limit = 20, config?: RequestConfig) =>
    api.get<Page<ProviderEvent>>(providerEventPaths.list, { params: { page, limit }, signal: config?.signal }).then(result),
  get: (eventId: string, config?: RequestConfig) =>
    api.get<ProviderEvent>(providerEventPaths.event(eventId), { signal: config?.signal }).then(result),
  assignments: (eventId: string, config?: RequestConfig) =>
    api.get<EventAssignment[]>(providerEventPaths.assignments(eventId), { signal: config?.signal }).then(result),
  assignment: (assignmentId: string, config?: RequestConfig) =>
    api.get<EventAssignment>(providerEventPaths.assignment(assignmentId), { signal: config?.signal }).then(result),
  providerAssignments: (page = 1, limit = 20, status?: AssignmentStatus, config?: RequestConfig) =>
    api.get<Page<ProviderAssignment>>(providerEventPaths.providerAssignments, { params: { page, limit, ...(status ? { status } : {}) }, signal: config?.signal }).then(result),
  providerAssignment: (assignmentId: string, config?: RequestConfig) =>
    api.get<ProviderAssignment>(providerEventPaths.providerAssignment(assignmentId), { signal: config?.signal }).then(result),
  acceptAssignment: (assignmentId: string) =>
    api.post<EventAssignment>(providerEventPaths.accept(assignmentId)).then(result),
  rejectAssignment: (assignmentId: string, reason: string) =>
    api.post<EventAssignment>(providerEventPaths.reject(assignmentId), { reason }).then(result),
  services: (eventId: string, page = 1, limit = 100, config?: RequestConfig) =>
    api.get<Page<EventService>>(providerEventPaths.services(eventId), { params: { page, limit }, signal: config?.signal }).then(result),
  tasks: (eventId: string, config?: RequestConfig) =>
    api.get<EventTask[]>(providerEventPaths.tasks(eventId), { signal: config?.signal }).then(result),
  updateTask: (eventId: string, taskId: string, status: TaskStatus, note?: string) =>
    api.patch<EventTask>(providerEventPaths.taskStatus(eventId, taskId), { status, ...(note?.trim() ? { note: note.trim() } : {}) }).then(result),
  createTask: (eventId: string, assignmentId: string, body: { title: string; description?: string; dueAt?: string }) =>
    api.post<EventTask>(providerEventPaths.createTask(eventId, assignmentId), body).then(result),
  timeline: (eventId: string, config?: RequestConfig) =>
    api.get<EventMilestone[]>(providerEventPaths.timeline(eventId), { signal: config?.signal }).then(result),
};

