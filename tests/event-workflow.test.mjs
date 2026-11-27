import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedTaskTransitions,
  createSingleFlight,
  filterOperationalTasks,
  isAcceptedLead,
  providerEventPaths,
} from '../services/event-workflow.ts';

test('provider event request paths match the audited REST contract', () => {
  assert.equal(providerEventPaths.list, '/events');
  assert.equal(providerEventPaths.event('event-1'), '/events/event-1');
  assert.equal(providerEventPaths.services('event-1'), '/events/event-1/services');
  assert.equal(providerEventPaths.assignments('event-1'), '/events/event-1/assignments');
  assert.equal(providerEventPaths.assignment('assignment-1'), '/events/assignments/assignment-1');
  assert.equal(providerEventPaths.providerAssignments, '/provider/assignments');
  assert.equal(providerEventPaths.providerAssignment('assignment-1'), '/provider/assignments/assignment-1');
  assert.equal(providerEventPaths.accept('assignment-1'), '/events/assignments/assignment-1/accept');
  assert.equal(providerEventPaths.reject('assignment-1'), '/events/assignments/assignment-1/reject');
  assert.equal(providerEventPaths.tasks('event-1'), '/events/event-1/tasks');
  assert.equal(providerEventPaths.taskStatus('event-1', 'task-1'), '/events/event-1/tasks/task-1/status');
  assert.equal(providerEventPaths.createTask('event-1', 'assignment-1'), '/events/event-1/assignments/assignment-1/tasks');
  assert.equal(providerEventPaths.timeline('event-1'), '/events/event-1/timeline');
  assert.equal(providerEventPaths.event('id/with slash'), '/events/id%2Fwith%20slash');
});

test('task transitions mirror the backend state machine and reject terminal changes', () => {
  assert.deepEqual(allowedTaskTransitions('PENDING'), ['IN_PROGRESS', 'BLOCKED', 'CANCELLED']);
  assert.deepEqual(allowedTaskTransitions('IN_PROGRESS'), ['BLOCKED', 'COMPLETED', 'CANCELLED']);
  assert.deepEqual(allowedTaskTransitions('BLOCKED'), ['IN_PROGRESS', 'CANCELLED']);
  assert.deepEqual(allowedTaskTransitions('COMPLETED'), []);
  assert.deepEqual(allowedTaskTransitions('CANCELLED'), []);
});

test('operational task views exclude pending, rejected, and cancelled assignment work', () => {
  const assignments = [
    { id: 'accepted', role: 'SERVICE_PROVIDER', status: 'ACCEPTED' },
    { id: 'pending', role: 'SERVICE_PROVIDER', status: 'PENDING' },
    { id: 'cancelled', role: 'SERVICE_PROVIDER', status: 'CANCELLED' },
  ];
  const tasks = assignments.map((assignment) => ({ id: `task-${assignment.id}`, assignmentId: assignment.id, status: 'PENDING' }));
  assert.deepEqual(filterOperationalTasks(tasks, assignments).map((task) => task.id), ['task-accepted']);
});

test('only the accepted lead role grants coordination view', () => {
  assert.equal(isAcceptedLead([{ id: 'lead', role: 'LEAD_EVENT_MANAGER', status: 'ACCEPTED' }]), true);
  assert.equal(isAcceptedLead([{ id: 'lead', role: 'LEAD_EVENT_MANAGER', status: 'PENDING' }]), false);
});

test('single-flight gate issues one request for rapid duplicate actions', async () => {
  const gate = createSingleFlight();
  let calls = 0;
  let release;
  const action = () => new Promise((resolve) => { calls += 1; release = resolve; });
  const first = gate.run(action);
  const second = gate.run(action);
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);
  release('updated');
  assert.equal(await first, 'updated');
  assert.equal(gate.isRunning(), false);
});
