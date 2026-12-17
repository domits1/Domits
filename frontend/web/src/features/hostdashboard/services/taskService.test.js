/**
 * @jest-environment jsdom
 */

jest.mock('../../../services/getAccessToken', () => ({
    getAccessToken: () => 'Bearer token-1',
}));

import { updateTask, createTask, fetchTasks, escalateTask, approveTask, rejectTask } from './taskService';

describe('createTask', () => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    test('includes assignee_team_member_id when assigning to a team member', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ id: 'task-1' }),
        });

        await createTask({ title: 'Clean', assignee: 'housekeeper@example.com', assignee_team_member_id: 'member-1' });

        const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(body.assignee_team_member_id).toBe('member-1');
        expect(body.assignee_name).toBe('housekeeper@example.com');
    });

    test('omits assignee_team_member_id when assigning to the host', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ id: 'task-1' }),
        });

        await createTask({ title: 'Clean', assignee: 'Alex Host', assignee_team_member_id: '' });

        const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(body).not.toHaveProperty('assignee_team_member_id');
        expect(body.assignee_name).toBe('Alex Host');
    });
});

describe('createTask guest and booking links', () => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    const send = async (taskData) => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ id: 'task-1' }) });
        await createTask(taskData);
        return JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    };

    test('sends the guest, the booking and the source once, when the task is created', async () => {
        const body = await send({ title: 'Cot', guest_id: 'guest-9', booking_id: 'booking-7', source: 'guest_request' });

        expect(body).toEqual(expect.objectContaining({ guest_id: 'guest-9', booking_id: 'booking-7', source: 'guest_request' }));
    });

    test('leaves them out of a task made by hand', async () => {
        const body = await send({ title: 'Clean', guest_id: '', booking_id: '' });

        expect(body).not.toHaveProperty('guest_id');
        expect(body).not.toHaveProperty('booking_id');
        expect(body).not.toHaveProperty('source');
    });
});

describe('updateTask guest and booking links', () => {
    test('does not send the guest, the booking or the source of a loaded task, which the server refuses to change', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({}) });

        await updateTask('task-1', { title: 'Renamed', guest_id: 'guest-9', booking_id: 'booking-7', source: 'guest_request' });

        const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(body).toEqual({ title: 'Renamed' });
        delete globalThis.fetch;
    });
});

describe('updateTask', () => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    test('includes assignee_team_member_id when reassigning to a team member', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ message: 'Task updated successfully' }),
        });

        await updateTask('task-1', { assignee: 'maintenance@example.com', assignee_team_member_id: 'member-2' });

        const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(body.assignee_team_member_id).toBe('member-2');
        expect(body.assignee_name).toBe('maintenance@example.com');
    });

    test('omits assignee_team_member_id when reassigning to the host', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ message: 'Task updated successfully' }),
        });

        await updateTask('task-1', { assignee: 'Alex Host', assignee_team_member_id: '' });

        const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
        expect(body).not.toHaveProperty('assignee_team_member_id');
        expect(body.assignee_name).toBe('Alex Host');
    });

    test('throws the backend-provided message on a failed update', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 400,
            json: jest.fn().mockResolvedValue({ message: 'Cannot complete task: required checklist items are not all checked' }),
        });

        await expect(updateTask('task-1', { status: 'Completed' }))
            .rejects.toThrow('Cannot complete task: required checklist items are not all checked');
    });

    test('falls back to a generic message when the error body has none', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: jest.fn().mockRejectedValue(new Error('not json')),
        });

        await expect(updateTask('task-1', { status: 'Completed' }))
            .rejects.toThrow('Failed to update task: 500');
    });

    test('returns the parsed response on success', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ message: 'Task updated successfully' }),
        });

        await expect(updateTask('task-1', { title: 'Renamed' }))
            .resolves.toEqual({ message: 'Task updated successfully' });
    });
});

describe('fetchTasks', () => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    test('maps sla_status to slaStatus', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue([
                { id: 'task-1', sla_status: 'BREACHED' },
            ]),
        });

        const tasks = await fetchTasks();

        expect(tasks[0].slaStatus).toBe('BREACHED');
    });
});

describe('escalateTask', () => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    test('posts to the escalate action with the task id', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: jest.fn().mockResolvedValue({ message: 'Task escalated successfully' }),
        });

        await escalateTask('task-1');

        expect(globalThis.fetch).toHaveBeenCalledWith(
            expect.stringContaining('action=escalate'),
            expect.objectContaining({ method: 'POST' })
        );
        expect(globalThis.fetch.mock.calls[0][0]).toContain('id=task-1');
    });

    test('sends asHostId so a manager escalates under the host they are managing', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ message: 'done' }) });

        await escalateTask('task-1', 'host-9');

        expect(globalThis.fetch.mock.calls[0][0]).toContain('asHostId=host-9');
    });

    test('sends no asHostId when the caller is working on their own tasks', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ message: 'done' }) });

        await escalateTask('task-1');

        expect(globalThis.fetch.mock.calls[0][0]).not.toContain('asHostId');
    });

    test('throws the backend message on a failed escalate', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 400,
            json: jest.fn().mockResolvedValue({ message: 'Task is not breaching its SLA' }),
        });

        await expect(escalateTask('task-1')).rejects.toThrow('Task is not breaching its SLA');
    });

    test('falls back to a generic message when the error body has none', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: jest.fn().mockRejectedValue(new Error('not json')),
        });

        await expect(escalateTask('task-1')).rejects.toThrow('Failed to escalate task: 500');
    });
});

describe.each([
    ['approveTask', approveTask, 'approve', 'Failed to approve task: 500'],
    ['rejectTask', rejectTask, 'reject', 'Failed to reject task: 500'],
])('%s', (_name, call, action, fallbackMessage) => {
    afterEach(() => {
        delete globalThis.fetch;
    });

    test(`posts to the ${action} action with the task id`, async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ message: 'done' }) });

        await expect(call('task-1')).resolves.toEqual({ message: 'done' });

        expect(globalThis.fetch).toHaveBeenCalledWith(
            expect.stringContaining(`action=${action}`),
            expect.objectContaining({ method: 'POST' })
        );
        expect(globalThis.fetch.mock.calls[0][0]).toContain('id=task-1');
    });

    test('sends asHostId so a manager reviews the task under the host they are managing', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ message: 'done' }) });

        await call('task-1', 'host-9');

        expect(globalThis.fetch.mock.calls[0][0]).toContain('asHostId=host-9');
    });

    test('sends no asHostId when the caller is working on their own tasks', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue({ message: 'done' }) });

        await call('task-1');

        expect(globalThis.fetch.mock.calls[0][0]).not.toContain('asHostId');
    });

    test('throws the backend message when it fails', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 400,
            json: jest.fn().mockResolvedValue({ message: 'Only a completed task can be reviewed' }),
        });

        await expect(call('task-1')).rejects.toThrow('Only a completed task can be reviewed');
    });

    test('falls back to a generic message when the error body has none', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: jest.fn().mockRejectedValue(new Error('not json')),
        });

        await expect(call('task-1')).rejects.toThrow(fallbackMessage);
    });
});
