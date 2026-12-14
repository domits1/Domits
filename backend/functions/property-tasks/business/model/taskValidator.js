import { BadRequestException } from "../../util/exception/badRequestException.js";

export const VALID_TASK_TYPES = [
    'Cleaning', 'Maintenance', 'Inspection', 'Mid-stay',
    'Sanitation', 'Check-in', 'Inventory', 'Administration', 'Issue',
    'Guest Experience', 'Finance', 'Revenue'
];

export const VALID_TASK_STATUSES = ['Pending', 'In progress', 'Completed', 'Cancelled'];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isValidUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

const MAX_LINK_ID_LENGTH = 255;

const isValidLinkId = (value) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_LINK_ID_LENGTH;

export const isPastDueDate = (dueDate) => {
    if (!dueDate) return false;
    const startOfTodayUtc = new Date(new Date().toISOString().split('T')[0]).getTime();
    return new Date(dueDate).getTime() < startOfTodayUtc;
};

export const validateTaskPayload = (data) => {
    const errors = [];

    if (!data.title || data.title.trim().length === 0) {
        errors.push("Title is required");
    }

    if (!data.property_id) {
        errors.push("property_id is required");
    }

    if (!data.property_snapshot_label) {
        errors.push("property_snapshot_label is required");
    }

    if (!data.type || !VALID_TASK_TYPES.includes(data.type)) {
        errors.push(`type must be one of: ${VALID_TASK_TYPES.join(", ")}`);
    }

    if (data.due_date && isPastDueDate(data.due_date)) {
        errors.push("due_date cannot be in the past");
    }

    if (data.assignee_team_member_id && !isValidUuid(data.assignee_team_member_id)) {
        errors.push("assignee_team_member_id must be a valid UUID");
    }

    if (data.parent_task_id && !isValidUuid(data.parent_task_id)) {
        errors.push("parent_task_id must be a valid UUID");
    }

    if (data.guest_id != null && !isValidLinkId(data.guest_id)) {
        errors.push(`guest_id must be a text of 1 to ${MAX_LINK_ID_LENGTH} characters`);
    }

    if (data.booking_id != null && !isValidLinkId(data.booking_id)) {
        errors.push(`booking_id must be a text of 1 to ${MAX_LINK_ID_LENGTH} characters`);
    }

    if (errors.length > 0) {
        throw new BadRequestException(`Validation failed: ${errors.join(", ")}`);
    }

    return true;
};
