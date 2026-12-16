import * as taskRepository from "../../data/taskRepository.js";
import { validateTaskPayload, VALID_TASK_TYPES, VALID_TASK_STATUSES, isPastDueDate, isValidUuid } from "../model/taskValidator.js";
import { computeSlaStatus, RESOLVED_STATUSES } from "../model/slaStatus.js";
import {
    findAttachmentOfTask,
    parseStoredAttachments,
    attachmentsOfHost,
    assertAttachmentsOfHost,
    newAttachmentFile,
} from "../model/taskAttachments.js";
import { getHostEmailById, getAssigneeEmailById, sendTaskEscalationEmail } from "./taskEscalationService.js";
import { notifyTaskAssigned, notifyTaskCompleted } from "./taskNotificationService.js";
import { notifyGuestRequestCompleted } from "./taskGuestMessageService.js";
import { notifyTaskApproved, notifyTaskRejected } from "./taskReviewNotificationService.js";
import Database from "database";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { BadRequestException } from "../../util/exception/badRequestException.js";
import { assertOnlyEditableFields, TASK_EDITOR_ROLES } from "../model/editableTaskFields.js";
import { NotFoundException } from "../../util/exception/notFoundException.js";
import { UnauthorizedException } from "../../util/exception/unauthorizedException.js";
const s3 = new S3Client({ region: "eu-north-1" });
const BUCKET_NAME = "domits-task-attachments";

export const getTasks = async (hostId, filters) => {
    const dataSource = await Database.getInstance();
    const tasks = await taskRepository.getTasksFromDb(dataSource, hostId, filters);
    const now = Date.now();
    return tasks.map(task => ({ ...task, sla_status: computeSlaStatus(task, now) }));
};

export const createTask = async (hostId, taskData) => {
    const dataSource = await Database.getInstance();

    validateTaskPayload(taskData);
    const attachments = taskData.attachments ?? [];
    assertAttachmentsOfHost(hostId, attachments);
    await assertBookingLinks(dataSource, hostId, taskData);

    const assigneeName = taskData.assignee_team_member_id
        ? await resolveAssigneeName(dataSource, hostId, taskData.assignee_team_member_id)
        : taskData.assignee_name || null;

    const parentTaskId = taskData.parent_task_id
        ? await resolveParentTaskId(dataSource, hostId, taskData.parent_task_id)
        : null;

    const taskRecord = {
        host_id: hostId,
        property_id: taskData.property_id,
        property_snapshot_label: taskData.property_snapshot_label,
        title: taskData.title,
        type: taskData.type,
        description: taskData.description || null,
        status: 'Pending',
        priority: taskData.priority || 'Medium',
        due_date: taskData.due_date ? new Date(taskData.due_date).getTime() : null,
        assignee_name: assigneeName,
        assignee_team_member_id: taskData.assignee_team_member_id || null,
        parent_task_id: parentTaskId,
        attachments: attachments.length > 0 ? JSON.stringify(attachments) : null,
        source: taskData.source || null,
        guest_id: taskData.guest_id || null,
        booking_id: taskData.booking_id || null,
        created_at: Date.now(),
        updated_at: Date.now()
    };

    const newTask = await taskRepository.saveTaskToDb(dataSource, taskRecord);

    await logActivity(dataSource, {
        taskId: newTask.id,
        userId: hostId,
        actionType: 'TASK_CREATED',
        newValue: 'Task created'
    });

    if (newTask.assignee_team_member_id) {
        await notifyTaskAssigned(hostId, newTask);
    }

    return newTask;
};

const applyTaskUpdate = async (hostId, taskId, updateData, { actorIsTeamMember = false } = {}) => {
    const dataSource = await Database.getInstance();

    const oldTask = await taskRepository.getTaskById(dataSource, taskId, hostId);
    if (!oldTask) throw new NotFoundException("Task not found or access denied");

    const fieldsToUpdate = Object.fromEntries(
        Object.entries({ ...updateData }).filter(([, v]) => v !== undefined)
    );

    if (fieldsToUpdate.status !== undefined && !VALID_TASK_STATUSES.includes(fieldsToUpdate.status)) {
        throw new BadRequestException(`Invalid status: ${fieldsToUpdate.status}. Must be one of: ${VALID_TASK_STATUSES.join(", ")}`);
    }

    if (oldTask.status === 'Cancelled' && fieldsToUpdate.status !== undefined && fieldsToUpdate.status !== 'Cancelled') {
        throw new BadRequestException("Cancelled tasks cannot change status");
    }

    if (fieldsToUpdate.status !== undefined && fieldsToUpdate.status !== oldTask.status) {
        fieldsToUpdate.approved_at = null;
    }

    if (fieldsToUpdate.due_date !== undefined) {
    const nextDueDate = fieldsToUpdate.due_date === null ? null : new Date(fieldsToUpdate.due_date).getTime();
    if (nextDueDate !== oldTask.due_date && isPastDueDate(nextDueDate)) {
            throw new BadRequestException("due_date cannot be in the past");
    }
    fieldsToUpdate.due_date = nextDueDate;
    }

    if (fieldsToUpdate.type && !VALID_TASK_TYPES.includes(fieldsToUpdate.type)) {
        throw new BadRequestException(`Invalid type: ${fieldsToUpdate.type}. Must be one of: ${VALID_TASK_TYPES.join(", ")}`);
    }

    const isMovedToAnotherProperty = fieldsToUpdate.property_id !== undefined && fieldsToUpdate.property_id !== oldTask.property_id;
    if (isMovedToAnotherProperty) {
        await assertPropertyOfHost(dataSource, hostId, fieldsToUpdate.property_id);
    }

    if (fieldsToUpdate.assignee_team_member_id !== undefined) {
        if (fieldsToUpdate.assignee_team_member_id && !isValidUuid(fieldsToUpdate.assignee_team_member_id)) {
            throw new BadRequestException("assignee_team_member_id must be a valid UUID");
        }
        fieldsToUpdate.assignee_name = fieldsToUpdate.assignee_team_member_id
            ? await resolveAssigneeName(dataSource, hostId, fieldsToUpdate.assignee_team_member_id)
            : null;
    }

    if (fieldsToUpdate.parent_task_id !== undefined) {
        if (fieldsToUpdate.parent_task_id) {
            if (!isValidUuid(fieldsToUpdate.parent_task_id)) {
                throw new BadRequestException("parent_task_id must be a valid UUID");
            }
            if (fieldsToUpdate.parent_task_id === taskId) {
                throw new BadRequestException("parent_task_id cannot reference itself");
            }
            fieldsToUpdate.parent_task_id = await resolveParentTaskId(dataSource, hostId, fieldsToUpdate.parent_task_id);
        }
    }

    let removedKeys = [];
    if (fieldsToUpdate.attachments !== undefined) {
        const oldKeys = parseStoredAttachments(oldTask.attachments);
        const newKeys = fieldsToUpdate.attachments ?? [];
        assertAttachmentsOfHost(hostId, newKeys, oldKeys);
        removedKeys = attachmentsOfHost(hostId, oldKeys.filter(key => !newKeys.includes(key)));
        fieldsToUpdate.attachments = newKeys.length > 0 ? JSON.stringify(newKeys) : null;
    }

    const isNewlyCompleted = fieldsToUpdate.status === 'Completed' && oldTask.status !== 'Completed';
    if (isNewlyCompleted) {
        const checklistItems = await taskRepository.getChecklistItemsForTask(dataSource, taskId);
        const hasIncompleteRequiredItems = checklistItems.some(item => item.is_required && !item.is_checked);
        if (hasIncompleteRequiredItems) {
            throw new BadRequestException("Cannot complete task: required checklist items are not all checked");
        }
        fieldsToUpdate.completed_date = Date.now();
    }

    fieldsToUpdate.updated_at = Date.now();

    if (isNewlyCompleted) {
        // Two people can complete a task at the same moment. The write only applies while the task is
        // not completed, so one of them wins and only that one logs and notifies.
        const applied = await taskRepository.updateTaskUnlessCompleted(dataSource, taskId, fieldsToUpdate);
        if (!applied) {
            return { message: "Task updated successfully" };
        }
    } else {
        await taskRepository.updateTaskInDb(dataSource, taskId, fieldsToUpdate);
    }

    await removeAttachmentsFromStorage(taskId, removedKeys);

    await logActivity(dataSource, {
        taskId,
        userId: hostId,
        actionType: 'TASK_UPDATED',
        oldValue: JSON.stringify(oldTask),
        newValue: JSON.stringify(fieldsToUpdate)
    });

    const isNewAssignee = Boolean(fieldsToUpdate.assignee_team_member_id)
        && fieldsToUpdate.assignee_team_member_id !== oldTask.assignee_team_member_id;
    if (isNewAssignee) {
        await notifyTaskAssigned(hostId, { ...oldTask, ...fieldsToUpdate });
    }

    // A host who completes their own task already knows, so only a team member's completion is worth an email.
    if (isNewlyCompleted && actorIsTeamMember) {
        await notifyTaskCompleted(hostId, { ...oldTask, ...fieldsToUpdate });
    }

    // A task made from a guest message tells the guest in their chat, whoever completes it.
    if (isNewlyCompleted) {
        await notifyGuestRequestCompleted(hostId, { ...oldTask, ...fieldsToUpdate });
    }

    return { message: "Task updated successfully" };
};

export const updateTask = async (hostId, taskId, updateData, { actorIsTeamMember = false } = {}) => {
    if (!taskId) throw new BadRequestException("id is required");
    const editorRole = actorIsTeamMember ? TASK_EDITOR_ROLES.TEAM_MEMBER : TASK_EDITOR_ROLES.HOST;
    assertOnlyEditableFields(editorRole, updateData);
    return await applyTaskUpdate(hostId, taskId, updateData, { actorIsTeamMember });
};

export const escalateTask = async (hostId, taskId) => {
    if (!taskId) throw new BadRequestException("id is required");

    const dataSource = await Database.getInstance();
    const task = await taskRepository.getTaskById(dataSource, taskId, hostId);
    if (!task) throw new Error("Task not found or access denied");

    if (task.escalated_at) {
        throw new BadRequestException("Task has already been escalated");
    }

    if (RESOLVED_STATUSES.has(task.status)) {
        throw new BadRequestException("Task is already closed");
    }

    const escalated_at = Date.now();
    const claimed = await taskRepository.escalateTaskInDb(dataSource, taskId, hostId, escalated_at);
    if (!claimed) {
        throw new BadRequestException("Task has already been escalated");
    }

    try {
        const recipientEmail = task.assignee_team_member_id
            ? await getAssigneeEmailById(task.assignee_team_member_id, hostId)
            : await getHostEmailById(hostId);
        await sendTaskEscalationEmail(recipientEmail, task);
    } catch (emailError) {
        console.error("[escalateTask] Failed to send the escalation email:", emailError);
        await taskRepository.updateTaskInDb(dataSource, taskId, { escalated_at: null });
        throw new Error("Failed to send the escalation email. Please try again or contact support.");
    }

    return { message: "Task escalated successfully" };
};

const reviewCompletedTask = async ({ hostId, taskId, actorId, claimInDb, actionType, notify, messages }) => {
    if (!taskId) throw new BadRequestException("id is required");

    const dataSource = await Database.getInstance();
    const task = await taskRepository.getTaskById(dataSource, taskId, hostId);
    if (!task) throw new NotFoundException("Task not found or access denied");

    if (task.assignee_team_member_id) {
        const assignee = await taskRepository.getTeamMemberById(dataSource, task.assignee_team_member_id, hostId);
        if (assignee?.member_user_id === actorId) {
            throw new UnauthorizedException("You cannot approve or reject a task assigned to you.");
        }
    }

    if (task.status !== "Completed") throw new BadRequestException(messages.notCompleted);
    if (task.approved_at) throw new BadRequestException(messages.alreadyApproved);

    const claimed = await claimInDb(dataSource, taskId, hostId, Date.now());
    if (!claimed) throw new BadRequestException("Task is no longer waiting for a decision");

    await logActivity(dataSource, { taskId, userId: actorId, actionType });
    await notify(task);

    return { message: messages.done };
};

export const approveTask = async (hostId, taskId, actorId) =>
    await reviewCompletedTask({
        hostId,
        taskId,
        actorId,
        claimInDb: (...args) => taskRepository.approveCompletedTaskInDb(...args),
        actionType: "TASK_APPROVED",
        notify: notifyTaskApproved,
        messages: {
            notCompleted: "Only a completed task can be approved",
            alreadyApproved: "Task has already been approved",
            done: "Task approved",
        },
    });

export const rejectTask = async (hostId, taskId, actorId) =>
    await reviewCompletedTask({
        hostId,
        taskId,
        actorId,
        claimInDb: (...args) => taskRepository.rejectCompletedTaskInDb(...args),
        actionType: "TASK_REJECTED",
        notify: notifyTaskRejected,
        messages: {
            notCompleted: "Only a completed task can be rejected",
            alreadyApproved: "An approved task cannot be rejected",
            done: "Task rejected and reopened",
        },
    });

export const deleteTask = async (hostId, taskId) => {
    if (!taskId) throw new BadRequestException("id is required");
    const dataSource = await Database.getInstance();
    const task = await taskRepository.getTaskById(dataSource, taskId, hostId);

    if (task?.status === "Completed") {
        throw new BadRequestException("A completed task cannot be deleted. Change its status first.");
    }

    if (task?.attachments) {
        await removeAttachmentsFromStorage(taskId, attachmentsOfHost(hostId, parseStoredAttachments(task.attachments)));
    }

    return await applyTaskUpdate(hostId, taskId, { is_legacy: true });
};

export const getUploadUrl = async (hostId, fileType, fileSize) => {
    const file = newAttachmentFile(hostId, fileType, fileSize);

    const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: file.key,
        ContentType: file.contentType,
        ContentLength: file.contentLength,
    });

    const uploadUrl = await getSignedUrl(s3, command, {
        expiresIn: 300,
        signableHeaders: new Set(["content-type", "content-length"]),
    });

    return {
        uploadUrl,
        key: file.key,
    };
};

export const getViewUrl = async (hostId, taskId, key) => {
    if (!isValidUuid(taskId)) throw new BadRequestException("taskId must be the id of a task");
    if (typeof key !== "string" || key.length === 0) throw new BadRequestException("key is required");

    const dataSource = await Database.getInstance();
    const task = await taskRepository.getTaskById(dataSource, taskId, hostId);
    const storedKey = findAttachmentOfTask(hostId, task, key);

    const command = new GetObjectCommand({
        Bucket: BUCKET_NAME,
        Key: storedKey,
    });
    return await getSignedUrl(s3, command, { expiresIn: 3600 });
};

const removeAttachmentsFromStorage = async (taskId, keys) => {
    if (keys.length === 0) return;
    try {
        const result = await s3.send(new DeleteObjectsCommand({
            Bucket: BUCKET_NAME,
            Delete: { Objects: keys.map(key => ({ Key: key })) },
        }));
        if (result?.Errors?.length > 0) {
            console.error(`Failed to remove ${result.Errors.length} attachment(s) of task ${taskId}`, result.Errors);
        }
    } catch (error) {
        console.error(`Failed to remove the attachments of task ${taskId}`, error);
    }
};

const resolveAssigneeName = async (dataSource, hostId, teamMemberId) => {
    const teamMember = await taskRepository.getTeamMemberById(dataSource, teamMemberId, hostId);
    if (!teamMember) {
        throw new BadRequestException("assignee_team_member_id does not belong to this host");
    }
    if (teamMember.status !== "active") {
        throw new BadRequestException("assignee_team_member_id must be an active team member of this host");
    }
    return teamMember.member_email;
};

const resolveParentTaskId = async (dataSource, hostId, parentTaskId) => {
    const parentTask = await taskRepository.getTaskById(dataSource, parentTaskId, hostId);
    if (!parentTask) {
        throw new BadRequestException("parent_task_id does not belong to this host");
    }
    return parentTaskId;
};

// A task about a guest must name a booking of this host, that booking's guest, and a task on that booking's property.
// The ids come from the browser, so without this a host could link a task to another host's booking and guest.
const assertBookingLinks = async (dataSource, hostId, { guest_id, booking_id, property_id }) => {
    if (!guest_id && !booking_id) return;
    if (!guest_id || !booking_id) {
        throw new BadRequestException("guest_id and booking_id must be sent together");
    }

    const booking = await taskRepository.getBookingOfHost(dataSource, booking_id, hostId);
    if (!booking) {
        throw new BadRequestException("booking_id does not belong to this host");
    }
    if (booking.guestid !== guest_id) {
        throw new BadRequestException("guest_id is not the guest of this booking");
    }
    if (booking.property_id !== property_id) {
        throw new BadRequestException("booking_id is not a booking of this property");
    }
};

const assertPropertyOfHost = async (dataSource, hostId, propertyId) => {
    const isPropertyId = typeof propertyId === "string" && propertyId.length > 0;
    const isOwnProperty = isPropertyId && await taskRepository.isPropertyOfHost(dataSource, propertyId, hostId);
    if (!isOwnProperty) {
        throw new BadRequestException("property_id does not belong to this host");
    }
};

export const logActivity = async (dataSource, { taskId, userId, actionType, oldValue = null, newValue = null }) => {
    const activityRecord = {
        task_id: taskId,
        user_id: userId,
        action_type: actionType,
        old_value: oldValue,
        new_value: newValue,
        created_at: Date.now()
    };

    return await taskRepository.saveActivityToDb(dataSource, activityRecord);
};
