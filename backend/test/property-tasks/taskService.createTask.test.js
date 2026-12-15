jest.mock("database", () => ({
    __esModule: true,
    default: { getInstance: jest.fn(async () => ({})) },
}));

const mockSaveTaskToDb = jest.fn();
const mockSaveActivityToDb = jest.fn();
const mockGetBookingOfHost = jest.fn();

jest.mock("../../functions/property-tasks/data/taskRepository.js", () => ({
    saveTaskToDb: (...args) => mockSaveTaskToDb(...args),
    saveActivityToDb: (...args) => mockSaveActivityToDb(...args),
    getBookingOfHost: (...args) => mockGetBookingOfHost(...args),
}));

const { createTask } = require("../../functions/property-tasks/business/service/taskService.js");

describe("createTask source field", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockSaveTaskToDb.mockImplementation(async (ds, record) => ({ id: "task-1", ...record }));
        mockSaveActivityToDb.mockResolvedValue();
    });

    const basePayload = { title: "Prepare for arrival", property_id: "prop-1", property_snapshot_label: "Villa Sunshine", type: "Check-in" };

    it("persists source when provided (automation-created task)", async () => {
        await createTask("host-1", { ...basePayload, source: "automation" });

        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ source: "automation" })
        );
    });

    it("persists a null source when not provided (manually-created task)", async () => {
        await createTask("host-1", basePayload);

        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ source: null })
        );
    });
});

describe("createTask guest and booking links", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockSaveTaskToDb.mockImplementation(async (ds, record) => ({ id: "task-1", ...record }));
        mockSaveActivityToDb.mockResolvedValue();
        mockGetBookingOfHost.mockResolvedValue({ id: "booking-1", guestid: "guest-1", property_id: "prop-1" });
    });

    const basePayload = { title: "Extra towels", property_id: "prop-1", property_snapshot_label: "Villa Sunshine", type: "Guest Experience" };
    const linkedPayload = { ...basePayload, source: "guest_request", guest_id: "guest-1", booking_id: "booking-1" };

    it("persists the guest and the booking the task belongs to", async () => {
        await createTask("host-1", linkedPayload);

        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ guest_id: "guest-1", booking_id: "booking-1" })
        );
    });

    it("looks the booking up under the signed-in host", async () => {
        await createTask("host-1", linkedPayload);

        expect(mockGetBookingOfHost).toHaveBeenCalledTimes(1);
        expect(mockGetBookingOfHost).toHaveBeenCalledWith(expect.anything(), "booking-1", "host-1");
    });

    it("persists null links, and looks nothing up, when the task is not about a guest (for example an automation task)", async () => {
        await createTask("host-1", basePayload);

        expect(mockGetBookingOfHost).not.toHaveBeenCalled();
        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ guest_id: null, booking_id: null })
        );
    });

    it("refuses a link that is not text, and saves nothing", async () => {
        await expect(createTask("host-1", { ...basePayload, guest_id: 42 })).rejects.toThrow(/guest_id must be a text/);

        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });

    it("refuses a booking that is not this host's (another host's booking id), and saves nothing", async () => {
        mockGetBookingOfHost.mockResolvedValue(null);

        await expect(createTask("host-1", linkedPayload)).rejects.toThrow("booking_id does not belong to this host");

        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });

    it("refuses a guest who is not the guest of the booking, and saves nothing", async () => {
        mockGetBookingOfHost.mockResolvedValue({ id: "booking-1", guestid: "someone-else", property_id: "prop-1" });

        await expect(createTask("host-1", linkedPayload)).rejects.toThrow("guest_id is not the guest of this booking");

        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });

    it("refuses a task on a different property than the booking, and saves nothing", async () => {
        mockGetBookingOfHost.mockResolvedValue({ id: "booking-1", guestid: "guest-1", property_id: "prop-2" });

        await expect(createTask("host-1", linkedPayload)).rejects.toThrow("booking_id is not a booking of this property");

        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });

    it.each([
        ["a guest without a booking", { guest_id: "guest-1" }],
        ["a booking without a guest", { booking_id: "booking-1" }],
    ])("refuses %s, and looks nothing up", async (_name, links) => {
        await expect(createTask("host-1", { ...basePayload, ...links })).rejects.toThrow("guest_id and booking_id must be sent together");

        expect(mockGetBookingOfHost).not.toHaveBeenCalled();
        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });
});
