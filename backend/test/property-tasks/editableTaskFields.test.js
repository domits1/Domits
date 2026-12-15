import { assertOnlyEditableFields, TASK_EDITOR_ROLES } from "../../functions/property-tasks/business/model/editableTaskFields.js";

describe("assertOnlyEditableFields", () => {
    it("lets a host and a team member change the task details", () => {
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.HOST, { title: "Renamed", status: "Completed" })).not.toThrow();
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.TEAM_MEMBER, { title: "Renamed", status: "Completed" })).not.toThrow();
    });

    it("names every field that cannot be changed", () => {
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.HOST, { host_id: "host-2", title: "Renamed", source: "x" }))
            .toThrow("These fields cannot be changed: host_id, source");
    });

    it("does not let anyone change the guest or the booking a task was created for", () => {
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.HOST, { guest_id: "guest-2", booking_id: "booking-2" }))
            .toThrow("These fields cannot be changed: guest_id, booking_id");
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.TEAM_MEMBER, { booking_id: "booking-2" }))
            .toThrow("These fields cannot be changed: booking_id");
    });

    it("lets a role it does not know change nothing", () => {
        expect(() => assertOnlyEditableFields("Traveler", { title: "Renamed" })).toThrow(/title/);
    });

    it("accepts an update without a body", () => {
        expect(() => assertOnlyEditableFields(TASK_EDITOR_ROLES.HOST, null)).not.toThrow();
    });
});
