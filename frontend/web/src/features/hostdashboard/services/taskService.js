import { getAccessToken } from "../../../services/getAccessToken";

export const TASKS_API_URL = "https://mzubqhvg7j.execute-api.eu-north-1.amazonaws.com/default";

export const getHeaders = () => ({
    "Content-Type": "application/json",
    Authorization: getAccessToken(),
});

const toUnixTimestamp = (dateString) => {
    if (!dateString) return null;
    return new Date(dateString).getTime();
};

const toDateString = (timestamp) => {
    if (!timestamp) return null;
    return new Date(Number(timestamp)).toISOString().split("T")[0];
};

const normalizeTask = (task) => ({
    ...task,
    property: task.property_snapshot_label || "",
    assignee: task.assignee_name || "",
    dueDate: toDateString(task.due_date),
    completedAt: toDateString(task.completed_date),
    isLegacy: task.is_legacy,
    slaStatus: task.sla_status ?? null,
    attachments: (() => { try { return task.attachments ? JSON.parse(task.attachments) : []; } catch { return []; } })(),
});

const toBackendPayload = (taskData) => {
    const payload = {};
    if (taskData.title !== undefined) payload.title = taskData.title;
    if (taskData.description !== undefined) payload.description = taskData.description || null;
    if (taskData.property_id !== undefined) payload.property_id = taskData.property_id;
    if (taskData.property_snapshot_label !== undefined || taskData.property !== undefined) {
        payload.property_snapshot_label = taskData.property_snapshot_label || taskData.property;
    }
    if (taskData.type !== undefined) payload.type = taskData.type;
    if (taskData.status !== undefined) payload.status = taskData.status;
    if (taskData.priority !== undefined) payload.priority = taskData.priority;
    if (taskData.dueDate !== undefined) payload.due_date = toUnixTimestamp(taskData.dueDate);
    if (taskData.assignee !== undefined || taskData.assignee_name !== undefined) {
        payload.assignee_name = taskData.assignee || taskData.assignee_name || null;
    }
    if (taskData.assignee_team_member_id) {
        payload.assignee_team_member_id = taskData.assignee_team_member_id;
    }
    if (taskData.attachments !== undefined) {
        payload.attachments = taskData.attachments;
    }
    return payload;
};

// Only sent when a task is created. The backend refuses to change the guest, the booking or the source later,
// and updateTask sends a whole loaded task, so these must stay out of toBackendPayload.
const toCreationLinks = (taskData) => {
    const links = {};
    if (taskData.guest_id) links.guest_id = taskData.guest_id;
    if (taskData.booking_id) links.booking_id = taskData.booking_id;
    if (taskData.source) links.source = taskData.source;
    return links;
};

export const fetchTasks = async (filters = {}, asHostId = null) => {
    const params = new URLSearchParams();
    if (filters.propertyId) params.set("propertyId", filters.propertyId);
    if (filters.status && filters.status !== "All statuses") params.set("status", filters.status);
    if (filters.priority && filters.priority !== "Any priority") params.set("priority", filters.priority);
    if (filters.assignee && filters.assignee !== "Anyone") params.set("assignee", filters.assignee);
    if (filters.search) params.set("search", filters.search);
    if (filters.sortBy) params.set("sortBy", filters.sortBy);
    if (filters.sortDir) params.set("sortDir", filters.sortDir);
    if (asHostId) params.set("asHostId", asHostId);

    const url = params.toString() ? `${TASKS_API_URL}?${params}` : TASKS_API_URL;
    const response = await fetch(url, { method: "GET", headers: getHeaders() });

    if (!response.ok) {
        throw new Error(`Failed to fetch tasks: ${response.status}`);
    }

    const tasks = await response.json();
    return tasks.map(normalizeTask);
};

export const createTask = async (taskData, asHostId = null) => {
    const url = asHostId ? `${TASKS_API_URL}?${new URLSearchParams({ asHostId })}` : TASKS_API_URL;
    const response = await fetch(url, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ ...toBackendPayload(taskData), ...toCreationLinks(taskData) }),
    });

    if (!response.ok) {
        throw new Error(`Failed to create task: ${response.status}`);
    }

    const created = await response.json();
    return normalizeTask(created);
};

export const updateTask = async (taskId, updateData, asHostId = null) => {
    const params = new URLSearchParams({ id: taskId });
    if (asHostId) params.set("asHostId", asHostId);
    const response = await fetch(`${TASKS_API_URL}?${params}`, {
        method: "PATCH",
        headers: getHeaders(),
        body: JSON.stringify(toBackendPayload(updateData)),
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || `Failed to update task: ${response.status}`);
    }

    return await response.json();
};

export const uploadTaskAttachment = async (file, asHostId = null) => {
    const params = new URLSearchParams({
        action: 'upload-url',
        fileType: file.type,
        fileSize: String(file.size),
    });
    if (asHostId) params.set('asHostId', asHostId);

    const response = await fetch(`${TASKS_API_URL}?${params}`, {
        method: "GET",
        headers: getHeaders(),
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(`${file.name}: ${errorBody?.message || `Failed to get upload URL: ${response.status}`}`);
    }

    const { uploadUrl, key } = await response.json();

    const upload = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
    });

    if (!upload.ok) {
        throw new Error(`${file.name} could not be uploaded. Please try again.`);
    }

    return key;
};

export const getAttachmentViewUrl = async (key, taskId, asHostId = null) => {
    const params = new URLSearchParams({ action: 'view-url', taskId, key });
    if (asHostId) params.set('asHostId', asHostId);
    const response = await fetch(`${TASKS_API_URL}?${params}`, {
        method: "GET",
        headers: getHeaders(),
    });

    if (!response.ok) throw new Error(`Failed to get view URL: ${response.status}`);
    const { viewUrl } = await response.json();
    return viewUrl;
};

const postTaskAction = async (action, taskId, asHostId = null) => {
    const params = new URLSearchParams({ action, id: taskId });
    if (asHostId) params.set("asHostId", asHostId);
    const response = await fetch(`${TASKS_API_URL}?${params}`, {
        method: "POST",
        headers: getHeaders(),
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || `Failed to ${action} task: ${response.status}`);
    }

    return await response.json();
};

export const escalateTask = async (taskId, asHostId = null) => await postTaskAction('escalate', taskId, asHostId);

export const approveTask = async (taskId, asHostId = null) => await postTaskAction('approve', taskId, asHostId);

export const rejectTask = async (taskId, asHostId = null) => await postTaskAction('reject', taskId, asHostId);

export const deleteTask = async (taskId) => {
    const response = await fetch(`${TASKS_API_URL}?id=${taskId}`, {
        method: "DELETE",
        headers: getHeaders(),
    });

    if (!response.ok) {
        throw new Error(`Failed to delete task: ${response.status}`);
    }

    return taskId;
};
