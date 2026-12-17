import MessageService from "./messageService.js";

const THREAD = {
  id: "thread-booking-1",
  hostId: "host-1",
  guestId: "guest-1",
  propertyId: "property-1",
  bookingId: "booking-1",
  platform: "DOMITS",
};

const BOOKING = { id: "booking-1", hostid: "host-1", guestid: "guest-1", property_id: "property-1", status: "Paid" };

const CONTEXT = {
  taskId: "task-1",
  hostId: "host-1",
  bookingId: "booking-1",
  guestId: "guest-1",
  propertyId: "property-1",
  content: "Your request has been taken care of by your host.",
};

const buildService = ({ booking = BOOKING, created = true } = {}) => {
  const realtimePublisher = jest.fn();
  const service = new MessageService({ realtimePublisher });
  service.bookingRepository = { getBookingById: jest.fn(async () => booking) };
  service.threadRepository = {
    findThreadByBookingId: jest.fn(async () => THREAD),
    getThreadById: jest.fn(async () => THREAD),
    createThread: jest.fn(),
    updateThreadActivity: jest.fn(),
  };
  service.messageRepository = {
    createMessageIfNotExists: jest.fn(async (data) => (created ? { id: "message-1", ...data } : false)),
  };
  return { service, realtimePublisher };
};

describe("MessageService task completion message", () => {
  test("stores one automated message from the host to the guest in the booking thread and publishes it", async () => {
    const { service, realtimePublisher } = buildService();

    const result = await service.sendTaskCompletionMessage(CONTEXT);

    expect(result.statusCode).toBe(201);
    expect(result.response).toMatchObject({ id: "message-1", threadId: "thread-booking-1", reused: false });
    expect(service.threadRepository.createThread).not.toHaveBeenCalled();
    expect(service.messageRepository.createMessageIfNotExists).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "thread-booking-1",
        senderId: "host-1",
        recipientId: "guest-1",
        content: CONTEXT.content,
        platformMessageId: "property-task-completed:task-1",
        direction: "OUTBOUND",
        deliveryStatus: "delivered",
      })
    );
    const { metadata } = service.messageRepository.createMessageIfNotExists.mock.calls[0][0];
    expect(JSON.parse(metadata)).toEqual({ isAutomated: true, messageType: "request_completed" });
    expect(service.threadRepository.updateThreadActivity).toHaveBeenCalledTimes(1);
    expect(realtimePublisher).toHaveBeenCalledTimes(1);
  });

  test("sends nothing again when the same task already has its message", async () => {
    const { service, realtimePublisher } = buildService({ created: false });

    const result = await service.sendTaskCompletionMessage(CONTEXT);

    expect(result.statusCode).toBe(200);
    expect(result.response).toMatchObject({ threadId: "thread-booking-1", reused: true });
    expect(service.threadRepository.updateThreadActivity).not.toHaveBeenCalled();
    expect(realtimePublisher).not.toHaveBeenCalled();
  });

  test("still returns the stored message when the live update fails", async () => {
    const { service, realtimePublisher } = buildService();
    realtimePublisher.mockRejectedValue(new Error("websocket down"));

    const result = await service.sendTaskCompletionMessage(CONTEXT);

    expect(result.statusCode).toBe(201);
    expect(result.response.diagnostic).toMatch(/realtime publish/);
  });

  test.each([
    ["a booking of another host", { hostId: "host-2" }, /host does not own/],
    ["a guest who is not the guest of the booking", { guestId: "guest-2" }, /not the guest of this booking/],
    ["a task on another property than the booking", { propertyId: "property-2" }, /property does not match/],
  ])("refuses %s and stores nothing", async (_name, patch, expected) => {
    const { service, realtimePublisher } = buildService();

    await expect(service.sendTaskCompletionMessage({ ...CONTEXT, ...patch })).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringMatching(expected),
    });

    expect(service.messageRepository.createMessageIfNotExists).not.toHaveBeenCalled();
    expect(realtimePublisher).not.toHaveBeenCalled();
  });

  test("refuses a booking that does not exist, and stores nothing", async () => {
    const { service } = buildService({ booking: null });

    await expect(service.sendTaskCompletionMessage(CONTEXT)).rejects.toMatchObject({ statusCode: 404 });

    expect(service.messageRepository.createMessageIfNotExists).not.toHaveBeenCalled();
  });

  test.each([
    ["a task id", { taskId: "" }],
    ["a host", { hostId: undefined }],
    ["a booking", { bookingId: null }],
    ["a guest", { guestId: "" }],
    ["a property", { propertyId: undefined }],
  ])("refuses a request without %s, before it looks anything up", async (_name, patch) => {
    const { service } = buildService();

    await expect(service.sendTaskCompletionMessage({ ...CONTEXT, ...patch })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(service.bookingRepository.getBookingById).not.toHaveBeenCalled();
  });

  test("refuses an empty message", async () => {
    const { service } = buildService();

    await expect(service.sendTaskCompletionMessage({ ...CONTEXT, content: "   " })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(service.messageRepository.createMessageIfNotExists).not.toHaveBeenCalled();
  });
});
