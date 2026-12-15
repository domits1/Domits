import ChannexAriOutboxWorker from "../../.shared/channelManagement/services/channexAriOutboxWorker.js";

const createWorker = ({ ready = [{ domitsPropertyId: "property-1" }], clock = [1000] } = {}) => {
  const times = [...clock];
  const outbox = {
    recoverStaleProcessing: jest.fn(async () => 0),
    findReadyProperties: jest.fn(async () => ready),
    cleanup: jest.fn(async () => 0),
  };
  const schemaGuard = { assertReady: jest.fn(async () => ({ ready: true })) };
  const worker = new ChannexAriOutboxWorker({
    outbox,
    schemaGuard,
    now: () => (times.length > 1 ? times.shift() : times[0]),
    log: { error: jest.fn() },
  });
  worker.processProperty = jest.fn(async () => "PROCESSED");
  return { worker, outbox, schemaGuard };
};

describe("ChannexAriOutboxWorker.run", () => {
  test("refuses to run before the migration is applied", async () => {
    const { worker, schemaGuard, outbox } = createWorker();
    schemaGuard.assertReady.mockRejectedValue(new Error("Channex ARI outbox schema is not ready."));

    await expect(worker.run()).rejects.toThrow("schema is not ready");
    expect(outbox.findReadyProperties).not.toHaveBeenCalled();
  });

  test("recovers stale rows, handles every ready property, then cleans up", async () => {
    const { worker, outbox } = createWorker({
      ready: [{ domitsPropertyId: "property-1" }, { domitsPropertyId: "property-2" }],
    });

    const summary = await worker.run();

    expect(outbox.recoverStaleProcessing).toHaveBeenCalled();
    expect(worker.processProperty).toHaveBeenCalledTimes(2);
    expect(outbox.cleanup).toHaveBeenCalled();
    expect(summary).toMatchObject({ properties: 2, outcomes: { PROCESSED: 2 }, errors: 0, stoppedEarly: false });
  });

  test("one failing property never stops the others", async () => {
    const { worker } = createWorker({ ready: [{ domitsPropertyId: "property-1" }, { domitsPropertyId: "property-2" }] });
    worker.processProperty.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("PROCESSED");

    const summary = await worker.run();

    expect(worker.processProperty).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ errors: 1, outcomes: { PROCESSED: 1 } });
  });

  test("starts no new property after the time budget", async () => {
    const { worker } = createWorker({
      ready: [{ domitsPropertyId: "property-1" }, { domitsPropertyId: "property-2" }],
      clock: [0, 0, 50_000],
    });

    const summary = await worker.run({ timeBudgetMs: 45_000 });

    expect(worker.processProperty).toHaveBeenCalledTimes(1);
    expect(summary.stoppedEarly).toBe(true);
  });

  test("gives every property the run's deadline, so it can stop between its own calls", async () => {
    const { worker } = createWorker({ clock: [1000] });

    await worker.run({ timeBudgetMs: 45_000 });

    expect(worker.processProperty).toHaveBeenCalledWith("property-1", { runStartedAt: 1000, deadline: 46_000 });
  });

  test("a 40001 while recovering stale rows means another run did it: carry on", async () => {
    const { worker, outbox } = createWorker();
    outbox.recoverStaleProcessing.mockRejectedValue(Object.assign(new Error("conflict"), { code: "40001" }));

    await expect(worker.run()).resolves.toMatchObject({ properties: 1 });
  });

  test("a failing cleanup does not fail the run", async () => {
    const { worker, outbox } = createWorker();
    outbox.cleanup.mockRejectedValue(new Error("cleanup failed"));

    await expect(worker.run()).resolves.toMatchObject({ properties: 1, cleaned: 0 });
  });

  // Design note D5: switch-offs run first but get at most 15 s, so the outbox keeps most of the minute and a
  // slow last row (4 Channex calls of up to 8 s) still ends before the Lambda's 60 s.
  test("runs the channel disconnects first, with at most 15 seconds of the run", async () => {
    const { worker } = createWorker({ clock: [1000] });
    const order = [];
    worker.disconnects = { run: jest.fn(async () => order.push("disconnects") && { CLOSED: 1 }) };
    worker.processProperty.mockImplementation(async () => order.push("property") && "PROCESSED");

    const summary = await worker.run({ timeBudgetMs: 45_000 });

    expect(worker.disconnects.run).toHaveBeenCalledWith({ deadline: 16_000 });
    expect(order).toEqual(["disconnects", "property"]);
    expect(summary.disconnects).toEqual({ CLOSED: 1 });
  });

  test("a run with less than 15 seconds gives the disconnects no more than the run has", async () => {
    const { worker } = createWorker({ clock: [1000] });
    worker.disconnects = { run: jest.fn(async () => ({})) };

    await worker.run({ timeBudgetMs: 5_000 });

    expect(worker.disconnects.run).toHaveBeenCalledWith({ deadline: 6_000 });
  });

  test("a failing disconnect step is logged and the outbox still runs", async () => {
    const { worker } = createWorker();
    worker.disconnects = { run: jest.fn(async () => Promise.reject(new Error("boom"))) };

    const summary = await worker.run();

    expect(worker.processProperty).toHaveBeenCalledTimes(1);
    expect(summary.disconnects).toEqual({ failed: true });
    expect(worker.log.error).toHaveBeenCalled();
  });

  test("with no time left it starts no property at all", async () => {
    const { worker } = createWorker();

    const summary = await worker.run({ timeBudgetMs: 0 });

    expect(worker.processProperty).not.toHaveBeenCalled();
    expect(summary.stoppedEarly).toBe(true);
  });
});
