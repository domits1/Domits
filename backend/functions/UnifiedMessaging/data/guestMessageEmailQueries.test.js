import { DataSource } from "typeorm";
import { Tables } from "../.shared/integrations/ORM/util/database/Tables.js";

jest.mock("../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("../.shared/integrations/ORM/index.js").default;
const MessageRepository = require("./messageRepository.js").default;
const BookingRepository = require("./bookingRepository.js").default;

describe("guest message email queries", () => {
  let query;

  beforeEach(async () => {
    const dataSource = new DataSource({ type: "postgres", entities: Tables });
    await dataSource.buildMetadatas();
    query = jest.fn(async () => ({ records: [] }));
    dataSource.createQueryRunner = () => ({ query, release: async () => {}, broadcaster: { broadcast: async () => {} } });
    Database.getInstance.mockResolvedValue(dataSource);
  });

  test("looks for an older unread message to the same host in the same conversation", async () => {
    const search = {
      messageId: "message-2",
      threadId: "thread-1",
      recipientId: "host-1",
      createdAt: 2000,
      since: 1000,
    };

    await expect(new MessageRepository().hasOlderUnreadMessage(search)).resolves.toBe(false);

    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain('"message"."isRead" = ');
    expect(sql).toMatch(/"createdAt" >= \$\d+ AND \("message"\."createdAt" < \$\d+ OR \("message"\."createdAt" = \$\d+ AND "message"\."id" < \$\d+\)\)/);
    expect(parameters).toEqual(["thread-1", "host-1", false, 1000, 2000, "message-2"]);
  });

  test("finds the older unread message", async () => {
    query.mockResolvedValue({ records: [{ message_id: "message-1" }] });

    await expect(
      new MessageRepository().hasOlderUnreadMessage({ messageId: "message-2", threadId: "t", recipientId: "h", createdAt: 2, since: 1 })
    ).resolves.toBe(true);
  });

  test("looks for an unread message that was emailed to the guest", async () => {
    query.mockResolvedValue({ records: [{ message_id: "message-1" }] });

    await expect(
      new MessageRepository().hasUnreadEmailedMessage({ threadId: "thread-1", recipientId: "guest-1", since: 1000 })
    ).resolves.toBe(true);

    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain('"message"."metadata" LIKE ');
    expect(parameters).toEqual(["thread-1", "guest-1", false, 1000, '%"emailedToGuestAt":%']);
  });

  test("marks a message as emailed and keeps its other metadata", async () => {
    const repository = new MessageRepository();
    repository.getMessageById = jest.fn(async () => ({ id: "message-1", metadata: '{"isAutomated":false}' }));

    await repository.markEmailed("message-1");

    const [sql, [metadata, id]] = query.mock.calls[0];
    expect(sql).toMatch(/^UPDATE .* SET "metadata" = \$1 WHERE "id" = \$2$/);
    expect(JSON.parse(metadata)).toEqual({ isAutomated: false, emailedToGuestAt: expect.any(Number) });
    expect(id).toBe("message-1");
  });

  test("reads only the title of the property", async () => {
    query.mockResolvedValue({ records: [{ property_id: "property-1", property_title: "Villa Sol" }] });

    await expect(new BookingRepository().getPropertyTitle("property-1")).resolves.toBe("Villa Sol");

    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain('"property"."title"');
    expect(sql).not.toContain('"description"');
    expect(parameters).toEqual(["property-1"]);
  });

  test("does not read a property without an id", async () => {
    await expect(new BookingRepository().getPropertyTitle(null)).resolves.toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  test("lists conversations with unread guest messages to the host in the window", async () => {
    query.mockResolvedValue({
      records: [{ hostId: "host-1", threadId: "thread-1", platform: "CHANNEX", bookingId: "booking-1", unread: "3" }],
    });

    await expect(new MessageRepository().findUnreadGuestConversations({ since: 1000, until: 2000 })).resolves.toEqual([
      { hostId: "host-1", threadId: "thread-1", platform: "CHANNEX", bookingId: "booking-1", unread: 3 },
    ]);

    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toMatch(/INNER JOIN "unified_thread" "thread" ON "thread"\."id" = "message"\."threadId"/);
    expect(sql).toContain('"message"."recipientId" = "thread"."hostId"');
    expect(sql).toMatch(/"message"\."createdAt" >= \$\d+ AND "message"\."createdAt" < \$\d+/);
    expect(sql).toContain('GROUP BY "thread"."id"');
    expect(parameters).toEqual([false, 1000, 2000]);
  });
});
