import { describe, expect, it, jest } from "@jest/globals";
import { ASSIGN_HOTEL_TASK, AVAILABILITY_TASK, createHandler, FULL_SYNC_TASK, RESERVATIONS_TASK } from "../../functions/SiteMinder-Integration/index.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const ENABLED = { SITEMINDER_RESERVATIONS_ENABLED: "true", SITEMINDER_PMS_CODE: "PMSXTEST" };

const summary = (overrides = {}) => ({ read: 2, skipped: 0, saved: 2, failed: 0, retryLater: 0, ...overrides });

const build = ({ runResult = summary(), env = ENABLED } = {}) => {
  const reservationSync = { run: jest.fn(async () => runResult) };
  const createServices = jest.fn(async () => ({ reservationSync }));
  const secretRepository = { getCredentials: jest.fn() };
  const secretRepositoryFactory = jest.fn(() => secretRepository);
  const handler = createHandler({ createServices, secretRepositoryFactory, env });
  return { handler, reservationSync, createServices, secretRepository, secretRepositoryFactory };
};

describe("SiteMinder-Integration handler", () => {
  it("runs one reservations sync and answers its counts", async () => {
    const { handler, reservationSync, createServices, secretRepository } = build();

    const response = await handler({ task: RESERVATIONS_TASK });

    expect(createServices).toHaveBeenCalledWith({ env: ENABLED, secretRepository });
    expect(reservationSync.run).toHaveBeenCalledTimes(1);
    expect(response).toEqual({ statusCode: 200, body: JSON.stringify(summary()) });
  });

  it("keeps the secret repository between runs so the login is read once per container", async () => {
    const { handler, secretRepositoryFactory, createServices } = build();

    await handler({ task: RESERVATIONS_TASK });
    await handler({ task: RESERVATIONS_TASK });

    expect(secretRepositoryFactory).toHaveBeenCalledTimes(1);
    expect(secretRepositoryFactory).toHaveBeenCalledWith(ENABLED);
    expect(createServices).toHaveBeenCalledTimes(2);
  });

  it.each([[undefined], [null], [{}], [{ task: "something-else" }], [{ task: "constructor" }]])(
    "answers 400 for an unknown task without calling SiteMinder (%#)",
    async (event) => {
      const { handler, createServices, secretRepositoryFactory } = build();

      const response = await handler(event);

      expect(response.statusCode).toBe(400);
      expect(JSON.parse(response.body)).toEqual({ message: "Unknown task, expected read-reservations or push-availability or full-sync or assign-hotel" });
      expect(secretRepositoryFactory).not.toHaveBeenCalled();
      expect(createServices).not.toHaveBeenCalled();
    }
  );

  it.each([[undefined], [""], ["false"], ["TRUE"], ["1"], [" yes "]])(
    "skips without reading the secret or calling SiteMinder when SITEMINDER_RESERVATIONS_ENABLED is %p",
    async (value) => {
      const { handler, createServices, secretRepositoryFactory } = build({
        env: { SITEMINDER_RESERVATIONS_ENABLED: value, SITEMINDER_PMS_CODE: "PMSXTEST" },
      });

      const response = await handler({ task: RESERVATIONS_TASK });

      expect(response.statusCode).toBe(200);
      expect(JSON.parse(response.body)).toEqual({ skipped: true, reason: "SITEMINDER_RESERVATIONS_ENABLED is not true" });
      expect(secretRepositoryFactory).not.toHaveBeenCalled();
      expect(createServices).not.toHaveBeenCalled();
    }
  );

  it("accepts the switch with spaces around true", async () => {
    const { handler, reservationSync } = build({ env: { ...ENABLED, SITEMINDER_RESERVATIONS_ENABLED: " true " } });

    await handler({ task: RESERVATIONS_TASK });

    expect(reservationSync.run).toHaveBeenCalledTimes(1);
  });

  it("does not fail when reservations were only refused to SiteMinder", async () => {
    const { handler } = build({ runResult: summary({ saved: 1, failed: 1 }) });

    const response = await handler({ task: RESERVATIONS_TASK });

    expect(response.statusCode).toBe(200);
  });

  it("fails the run with only the counts when a reservation has to wait for the next read, so the alarm sees it", async () => {
    const { handler } = build({ runResult: summary({ saved: 1, retryLater: 1 }) });

    const run = handler({ task: RESERVATIONS_TASK });

    await expect(run).rejects.toThrow(
      `SiteMinder reservations left 1 to retry: ${JSON.stringify(summary({ saved: 1, retryLater: 1 }))}`
    );
  });

  it("fails the run when a reservation without an id was skipped, so it is seen before SiteMinder fails it to the hotel", async () => {
    const { handler } = build({ runResult: summary({ skipped: 1 }) });

    await expect(handler({ task: RESERVATIONS_TASK })).rejects.toThrow(
      `SiteMinder reservations skipped 1 without an id: ${JSON.stringify(summary({ skipped: 1 }))}`
    );
  });

  it("names both problems when reservations were skipped and others have to wait", async () => {
    const { handler } = build({ runResult: summary({ skipped: 2, retryLater: 1 }) });

    await expect(handler({ task: RESERVATIONS_TASK })).rejects.toThrow(
      "SiteMinder reservations left 1 to retry and skipped 2 without an id: "
    );
  });

  it("lets a failed run surface, for example when the confirmation does not reach SiteMinder", async () => {
    const { handler, reservationSync } = build();
    reservationSync.run.mockRejectedValueOnce(new Error("SiteMinder timeout"));

    await expect(handler({ task: RESERVATIONS_TASK })).rejects.toThrow("SiteMinder timeout");
  });

  it("tries again on the next run when building the services failed", async () => {
    const { handler, createServices, reservationSync } = build();
    createServices.mockRejectedValueOnce(new Error("The SiteMinder secret needs a username and a password"));

    await expect(handler({ task: RESERVATIONS_TASK })).rejects.toThrow("needs a username and a password");
    await handler({ task: RESERVATIONS_TASK });

    expect(reservationSync.run).toHaveBeenCalledTimes(1);
  });
});

describe("SiteMinder-Integration handler, push-availability", () => {
  const AVAILABILITY_ON = { SITEMINDER_AVAILABILITY_ENABLED: "true", SITEMINDER_PMS_CODE: "PMSXTEST" };

  const buildAvailability = ({ runResult = { villas: 1, sent: 1, needsAttention: 0 }, env = AVAILABILITY_ON } = {}) => {
    const availabilityWorker = { run: jest.fn(async () => runResult) };
    const reservationSync = { run: jest.fn() };
    const createServices = jest.fn(async () => ({ availabilityWorker, reservationSync }));
    const secretRepositoryFactory = jest.fn(() => ({ getCredentials: jest.fn() }));
    const handler = createHandler({ createServices, secretRepositoryFactory, env });
    return { handler, availabilityWorker, reservationSync, createServices, secretRepositoryFactory };
  };

  it("runs the availability worker and nothing else, and answers its counts", async () => {
    const { handler, availabilityWorker, reservationSync } = buildAvailability();

    const response = await handler({ task: AVAILABILITY_TASK });

    expect(AVAILABILITY_TASK).toBe("push-availability");
    expect(availabilityWorker.run).toHaveBeenCalledTimes(1);
    expect(reservationSync.run).not.toHaveBeenCalled();
    expect(response).toEqual({ statusCode: 200, body: JSON.stringify({ villas: 1, sent: 1, needsAttention: 0 }) });
  });

  it.each([[undefined], ["false"], ["TRUE"], ["1"]])(
    "skips without reading the secret or the database when SITEMINDER_AVAILABILITY_ENABLED is %p, also when reservations are on",
    async (value) => {
      const { handler, createServices, secretRepositoryFactory } = buildAvailability({
        env: { ...ENABLED, SITEMINDER_AVAILABILITY_ENABLED: value },
      });

      const response = await handler({ task: AVAILABILITY_TASK });

      expect(JSON.parse(response.body)).toEqual({ skipped: true, reason: "SITEMINDER_AVAILABILITY_ENABLED is not true" });
      expect(secretRepositoryFactory).not.toHaveBeenCalled();
      expect(createServices).not.toHaveBeenCalled();
    }
  );

  it("does not turn reservations on with the availability switch", async () => {
    const { handler, createServices } = buildAvailability();

    const response = await handler({ task: RESERVATIONS_TASK });

    expect(JSON.parse(response.body)).toEqual({ skipped: true, reason: "SITEMINDER_RESERVATIONS_ENABLED is not true" });
    expect(createServices).not.toHaveBeenCalled();
  });

  it("fails the run when a villa needs attention, so the alarm sees it", async () => {
    const runResult = { villas: 2, sent: 1, failed: 1, needsAttention: 1 };
    const { handler } = buildAvailability({ runResult });

    await expect(handler({ task: AVAILABILITY_TASK })).rejects.toThrow(
      `SiteMinder availability needs attention for 1 villa(s): ${JSON.stringify(runResult)}`
    );
  });

  it("does not fail a run that only has to try a villa again", async () => {
    const { handler } = buildAvailability({ runResult: { villas: 1, retryLater: 1, needsAttention: 0 } });

    await expect(handler({ task: AVAILABILITY_TASK })).resolves.toMatchObject({ statusCode: 200 });
  });
});

describe("SiteMinder-Integration handler, full-sync", () => {
  const buildFullSync = ({ runResult = { villas: 1, queued: 1 }, enabled = "true" } = {}) => {
    const fullSync = { run: jest.fn(async () => runResult) };
    const availabilityWorker = { run: jest.fn() };
    const createServices = jest.fn(async () => ({ fullSync, availabilityWorker }));
    const handler = createHandler({
      createServices,
      secretRepositoryFactory: jest.fn(() => ({ getCredentials: jest.fn() })),
      env: { SITEMINDER_AVAILABILITY_ENABLED: enabled, SITEMINDER_PMS_CODE: "PMSXTEST" },
    });
    return { handler, fullSync, availabilityWorker, createServices };
  };

  it("queues the villa of the event and sends nothing itself", async () => {
    const { handler, fullSync, availabilityWorker } = buildFullSync();

    const response = await handler({ task: FULL_SYNC_TASK, domitsPropertyId: "villa-1" });

    expect(FULL_SYNC_TASK).toBe("full-sync");
    expect(fullSync.run).toHaveBeenCalledWith(expect.objectContaining({ domitsPropertyId: "villa-1" }));
    expect(availabilityWorker.run).not.toHaveBeenCalled();
    expect(response).toEqual({ statusCode: 200, body: JSON.stringify({ villas: 1, queued: 1 }) });
  });

  it("skips while sending availability is switched off, because nothing would be queued", async () => {
    const { handler, createServices } = buildFullSync({ enabled: "false" });

    const response = await handler({ task: FULL_SYNC_TASK, domitsPropertyId: "all" });

    expect(JSON.parse(response.body)).toEqual({ skipped: true, reason: "SITEMINDER_AVAILABILITY_ENABLED is not true" });
    expect(createServices).not.toHaveBeenCalled();
  });

  it("fails when a villa was not queued, so nobody thinks it is in sync", async () => {
    const { handler } = buildFullSync({ runResult: { villas: 2, queued: 1 } });

    await expect(handler({ task: FULL_SYNC_TASK, domitsPropertyId: "all" })).rejects.toThrow(
      "SiteMinder full sync queued only 1 of 2 villa(s)"
    );
  });

  it("names the villas that could not be queued, so only those are run again", async () => {
    const { handler } = buildFullSync({ runResult: { villas: 2, queued: 1, failed: ["villa-1"] } });

    await expect(handler({ task: FULL_SYNC_TASK, domitsPropertyId: "all" })).rejects.toThrow('"failed":["villa-1"]');
  });
});

describe("SiteMinder-Integration handler, assign-hotel task", () => {
  const buildAssign = ({ env = { SITEMINDER_PMS_CODE: "PMSXTEST" } } = {}) => {
    const hotelAssignment = { assign: jest.fn(async () => ({ outcome: "ASSIGNED", hotelCode: "PMSXTEST1" })) };
    const fullSync = { run: jest.fn() };
    const createServices = jest.fn(async () => ({ hotelAssignment, fullSync }));
    const handler = createHandler({ createServices, secretRepositoryFactory: jest.fn(() => ({})), env });
    return { handler, hotelAssignment, fullSync };
  };

  it("assigns the hotel of the event to the host while every switch is off, because it sends nothing to SiteMinder", async () => {
    const { handler, hotelAssignment, fullSync } = buildAssign();

    const response = await handler({ task: ASSIGN_HOTEL_TASK, userId: "host-1", hotelCode: "PMSXTEST1" });

    expect(ASSIGN_HOTEL_TASK).toBe("assign-hotel");
    expect(hotelAssignment.assign).toHaveBeenCalledWith(expect.objectContaining({ userId: "host-1", hotelCode: "PMSXTEST1" }));
    expect(fullSync.run).not.toHaveBeenCalled();
    expect(response).toEqual({ statusCode: 200, body: JSON.stringify({ outcome: "ASSIGNED", hotelCode: "PMSXTEST1" }) });
  });

  it("lets a refused assignment fail the run, so the person running it sees the code", async () => {
    const { handler, hotelAssignment } = buildAssign();
    hotelAssignment.assign.mockRejectedValueOnce(Object.assign(new Error("taken"), { code: "SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST" }));

    await expect(handler({ task: ASSIGN_HOTEL_TASK, userId: "host-2", hotelCode: "PMSXTEST1" })).rejects.toMatchObject({
      code: "SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST",
    });
  });
});
