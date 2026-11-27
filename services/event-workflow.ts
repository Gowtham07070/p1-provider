import type { TaskStatus } from './events';

export type WorkflowAssignment = { id: string; role: string; status: string };
export type WorkflowTask = { assignmentId: string; status: string };

const encode = (id: string) => encodeURIComponent(id);
export const providerEventPaths = {
  list: '/events',
  event: (eventId: string) => `/events/${encode(eventId)}`,
  services: (eventId: string) => `/events/${encode(eventId)}/services`,
  assignments: (eventId: string) => `/events/${encode(eventId)}/assignments`,
  assignment: (assignmentId: string) => `/events/assignments/${encode(assignmentId)}`,
  providerAssignments: '/provider/assignments',
  providerAssignment: (assignmentId: string) => `/provider/assignments/${encode(assignmentId)}`,
  accept: (assignmentId: string) => `/events/assignments/${encode(assignmentId)}/accept`,
  reject: (assignmentId: string) => `/events/assignments/${encode(assignmentId)}/reject`,
  tasks: (eventId: string) => `/events/${encode(eventId)}/tasks`,
  createTask: (eventId: string, assignmentId: string) => `/events/${encode(eventId)}/assignments/${encode(assignmentId)}/tasks`,
  taskStatus: (eventId: string, taskId: string) => `/events/${encode(eventId)}/tasks/${encode(taskId)}/status`,
  timeline: (eventId: string) => `/events/${encode(eventId)}/timeline`,
} as const;

export function allowedTaskTransitions(status: TaskStatus): TaskStatus[] {
  switch (status) {
    case 'PENDING': return ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'];
    case 'IN_PROGRESS': return ['BLOCKED', 'COMPLETED', 'CANCELLED'];
    case 'BLOCKED': return ['IN_PROGRESS', 'CANCELLED'];
    default: return [];
  }
}

export function acceptedAssignmentIds(assignments: WorkflowAssignment[]): Set<string> {
  return new Set(assignments.filter((assignment) => assignment.status === 'ACCEPTED').map((assignment) => assignment.id));
}

export function filterOperationalTasks<T extends WorkflowTask>(tasks: T[], assignments: WorkflowAssignment[]): T[] {
  const active = acceptedAssignmentIds(assignments);
  return tasks.filter((task) => active.has(task.assignmentId));
}

export function isAcceptedLead(assignments: WorkflowAssignment[]): boolean {
  return assignments.some((assignment) => assignment.role === 'LEAD_EVENT_MANAGER' && assignment.status === 'ACCEPTED');
}

export function createSingleFlight() {
  let active: Promise<unknown> | null = null;
  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      if (active) return active as Promise<T>;
      active = Promise.resolve().then(operation).finally(() => { active = null; });
      return active as Promise<T>;
    },
    isRunning: () => active !== null,
  };
}
