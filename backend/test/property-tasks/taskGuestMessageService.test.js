const mockSend = jest.fn();

jest.mock("@aws-sdk/client-lambda", () => ({
    LambdaClient: jest.fn().mockImplementation(() => ({ send: mockSend })),
    InvokeCommand: jest.fn().mockImplementation((input) => input),
}));

const {
    notifyGuestRequestCompleted,
    REQUEST_COMPLETED_MESSAGE,
} = require("../../functions/property-tasks/business/service/taskGuestMessageService.js");

const asPayload = (result) => Buffer.from(JSON.stringify(result));

const task = {
    id: "task-1",
    property_id: "prop-1",
    guest_id: "guest-1",
    booking_id: "booking-1",
};

describe("notifyGuestRequestCompleted", () => {
    let consoleErrorSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        mockSend.mockResolvedValue({ StatusCode: 200, Payload: asPayload({ statusCode: 201, body: "{}" }) });
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    it("asks UnifiedMessaging to message the guest in the chat of the booking", async () => {
        await notifyGuestRequestCompleted("host-1", task);

        expect(mockSend).toHaveBeenCalledTimes(1);
        const command = mockSend.mock.calls[0][0];
        expect(command.FunctionName).toBe("UnifiedMessaging");
        expect(command.InvocationType).toBe("RequestResponse");
        expect(JSON.parse(command.Payload)).toEqual({
            source: "domits.property-tasks",
            action: "SEND_TASK_COMPLETION_MESSAGE",
            detail: {
                taskId: "task-1",
                hostId: "host-1",
                bookingId: "booking-1",
                guestId: "guest-1",
                propertyId: "prop-1",
                content: REQUEST_COMPLETED_MESSAGE,
            },
        });
    });

    it("tells the guest about a request, and never uses the word task", () => {
        expect(REQUEST_COMPLETED_MESSAGE).toMatch(/request/i);
        expect(REQUEST_COMPLETED_MESSAGE).not.toMatch(/task/i);
    });

    it.each([
        ["without a guest", { guest_id: null }],
        ["without a booking", { booking_id: null }],
        ["without either", { guest_id: null, booking_id: null }],
        ["with the source guest_request but no links", { source: "guest_request", guest_id: null, booking_id: null }],
    ])("sends nothing for a task %s", async (_name, patch) => {
        await notifyGuestRequestCompleted("host-1", { ...task, ...patch });

        expect(mockSend).not.toHaveBeenCalled();
    });

    it.each([
        ["UnifiedMessaging refuses the booking", { StatusCode: 200, Payload: asPayload({ statusCode: 403 }) }],
        ["the invocation reports a function error", { StatusCode: 200, FunctionError: "Unhandled", Payload: asPayload({}) }],
    ])("logs and does not throw when %s", async (_name, response) => {
        mockSend.mockResolvedValue(response);

        await expect(notifyGuestRequestCompleted("host-1", task)).resolves.toBeUndefined();

        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("task-1"), expect.anything());
    });

    it("logs and does not throw when the invocation itself fails", async () => {
        mockSend.mockRejectedValue(new Error("access denied"));

        await expect(notifyGuestRequestCompleted("host-1", task)).resolves.toBeUndefined();

        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("task-1"), expect.any(Error));
    });
});
