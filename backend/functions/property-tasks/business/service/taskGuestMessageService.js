import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";

const lambdaClient = new LambdaClient({ region: "eu-north-1" });

const UNIFIED_MESSAGING_FUNCTION_NAME = process.env.UNIFIED_MESSAGING_LAMBDA_NAME || "UnifiedMessaging";

// Shown to the guest in the chat of the booking. It says "request", because the guest does not know about tasks.
export const REQUEST_COMPLETED_MESSAGE =
    "Your request has been taken care of by your host. If anything is still missing, just reply here.";

const parseResult = (payload) => {
    if (!payload) return null;
    return JSON.parse(Buffer.from(payload).toString("utf8"));
};

// The task is already saved when this runs, so a failed message is logged and must not fail the request.
// Only a task with both links is about a guest. The ids decide this, not the source, because the server
// does not require the ids for a task with the source guest_request. UnifiedMessaging checks the booking
// against the host, the guest and the property of the task before it stores anything.
export const notifyGuestRequestCompleted = async (hostId, task) => {
    if (!task?.guest_id || !task?.booking_id) {
        return;
    }
    try {
        const response = await lambdaClient.send(new InvokeCommand({
            FunctionName: UNIFIED_MESSAGING_FUNCTION_NAME,
            InvocationType: "RequestResponse",
            Payload: JSON.stringify({
                source: "domits.property-tasks",
                action: "SEND_TASK_COMPLETION_MESSAGE",
                detail: {
                    taskId: task.id,
                    hostId,
                    bookingId: task.booking_id,
                    guestId: task.guest_id,
                    propertyId: task.property_id,
                    content: REQUEST_COMPLETED_MESSAGE,
                },
            }),
        }));

        const result = parseResult(response?.Payload);
        if (response?.FunctionError || Number(result?.statusCode || 500) >= 400) {
            console.error(`Guest was not told that the request of task ${task.id} is completed`, {
                functionError: response?.FunctionError || null,
                statusCode: result?.statusCode || null,
            });
        }
    } catch (error) {
        console.error(`Failed to tell the guest that the request of task ${task.id} is completed`, error);
    }
};
