const mockAutomatedMessageControllerMethods = {
  send: jest.fn(),
  sendTaskCompletion: jest.fn(),
};

jest.mock("./controller/automatedMessageController.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockAutomatedMessageControllerMethods),
}));

jest.mock("../.shared/channelManagement/handler/channelManagementHandler.js", () => ({
  __esModule: true,
  handleChannelManagementEvent: jest.fn().mockResolvedValue(null),
}));

const { handler } = require("./index.js");

const taskCompletionEvent = {
  source: "domits.property-tasks",
  action: "SEND_TASK_COMPLETION_MESSAGE",
  detail: { taskId: "task-1" },
};

describe("UnifiedMessaging internal message events", () => {
  let consoleErrorSpy;

  beforeEach(() => {
    Object.values(mockAutomatedMessageControllerMethods).forEach((method) => method.mockReset());
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test("SEND_TASK_COMPLETION_MESSAGE from the property-tasks source reaches the task completion delivery", async () => {
    mockAutomatedMessageControllerMethods.sendTaskCompletion.mockResolvedValue({
      statusCode: 201,
      response: { id: "message-1" },
    });

    const response = await handler(taskCompletionEvent);

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({ id: "message-1" });
    expect(mockAutomatedMessageControllerMethods.sendTaskCompletion).toHaveBeenCalledWith(taskCompletionEvent);
    expect(mockAutomatedMessageControllerMethods.send).not.toHaveBeenCalled();
  });

  test("the automation event still reaches the automation delivery", async () => {
    const automationEvent = {
      source: "domits.automated-messaging",
      action: "SEND_AUTOMATED_DOMITS_MESSAGE",
      detail: {},
    };
    mockAutomatedMessageControllerMethods.send.mockResolvedValue({ statusCode: 201, response: { id: "message-2" } });

    const response = await handler(automationEvent);

    expect(response.statusCode).toBe(201);
    expect(mockAutomatedMessageControllerMethods.send).toHaveBeenCalledWith(automationEvent);
    expect(mockAutomatedMessageControllerMethods.sendTaskCompletion).not.toHaveBeenCalled();
  });

  test("a refusal keeps its status and message, and an unexpected error is hidden", async () => {
    mockAutomatedMessageControllerMethods.sendTaskCompletion
      .mockRejectedValueOnce(Object.assign(new Error("Task host does not own this booking."), { statusCode: 403 }))
      .mockRejectedValueOnce(new Error("database password in message"));

    const refused = await handler(taskCompletionEvent);
    const broken = await handler(taskCompletionEvent);

    expect(refused.statusCode).toBe(403);
    expect(JSON.parse(refused.body).message).toBe("Task host does not own this booking.");
    expect(broken.statusCode).toBe(500);
    expect(JSON.parse(broken.body).message).toBe("Internal Server Error");
  });

  test("the task completion event from another source is not delivered", async () => {
    await handler({ ...taskCompletionEvent, source: "somewhere.else" }).catch(() => {});

    expect(mockAutomatedMessageControllerMethods.sendTaskCompletion).not.toHaveBeenCalled();
  });
});
