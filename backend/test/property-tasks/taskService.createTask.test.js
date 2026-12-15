jest.mock("database", () => ({
    __esModule: true,
    default: { getInstance: jest.fn(async () => ({})) },
}));

const mockSaveTaskToDb = jest.fn();
const mockSaveActivityToDb = jest.fn();

jest.mock("../../functions/property-tasks/data/taskRepository.js", () => ({
    saveTaskToDb: (...args) => mockSaveTaskToDb(...args),
    saveActivityToDb: (...args) => mockSaveActivityToDb(...args),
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
    });

    const basePayload = { title: "Extra towels", property_id: "prop-1", property_snapshot_label: "Villa Sunshine", type: "Guest Experience" };

    it("persists the guest and the booking the task belongs to", async () => {
        await createTask("host-1", { ...basePayload, source: "guest_request", guest_id: "guest-1", booking_id: "booking-1" });

        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ guest_id: "guest-1", booking_id: "booking-1" })
        );
    });

    it("persists null links when the task is not about a guest (for example an automation task)", async () => {
        await createTask("host-1", basePayload);

        expect(mockSaveTaskToDb).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ guest_id: null, booking_id: null })
        );
    });

    it("refuses a link that is not text, and saves nothing", async () => {
        await expect(createTask("host-1", { ...basePayload, guest_id: 42 })).rejects.toThrow(/guest_id must be a text/);

        expect(mockSaveTaskToDb).not.toHaveBeenCalled();
    });
});
