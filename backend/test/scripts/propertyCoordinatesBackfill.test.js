import { describe, expect, it, jest } from "@jest/globals";
import { Property_Location } from "database/models/Property_Location";
import {
  MIN_REQUEST_INTERVAL_MS,
  backfillRows,
  buildReport,
  classifyRow,
  createThrottle,
  createThrottledFetch,
  fillNullCoordinates,
  isValidPoint,
  parseArgs,
  processRow,
  selectCandidates,
  selectPropertiesWithoutLocation,
  toGeocodeInput,
} from "../../scripts/lib/propertyCoordinatesBackfill.js";

const ROW = {
  property_id: "property-1",
  street: "Patak Soi 2",
  housenumber: 11,
  housenumberextension: "",
  postalcode: "83100",
  city: "Phuket",
  country: "Thailand",
  latitude: null,
  longitude: null,
};
const POINT = { latitude: 7.8804, longitude: 98.3923 };

// A query builder that records every call and answers with `result` at the end of the chain.
const buildQuery = (result) => {
  const calls = [];
  const query = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === "then") return undefined;
        return (...args) => {
          calls.push([name, ...args]);
          return ["getMany", "execute"].includes(name) ? Promise.resolve(result) : query;
        };
      },
    }
  );
  return { query, calls };
};

describe("parseArgs", () => {
  it("is a dry run without --commit, with no limit and no cursor", () => {
    expect(parseArgs([])).toEqual({ commit: false, limit: null, after: "" });
  });

  it("reads --commit, --limit and --after", () => {
    expect(parseArgs(["--commit", "--limit", "25", "--after", "property-9"])).toEqual({
      commit: true,
      limit: 25,
      after: "property-9",
    });
  });

  it.each([["0"], ["-3"], ["1.5"], ["abc"], [undefined]])("rejects --limit %s", (value) => {
    expect(() => parseArgs(["--limit", ...(value === undefined ? [] : [value])])).toThrow(/--limit/);
  });

  it("rejects --after without a value", () => {
    expect(() => parseArgs(["--after"])).toThrow(/--after/);
  });

  // A typo such as --apply would otherwise run a dry run while the operator believes it wrote.
  it("rejects an argument it does not know", () => {
    expect(() => parseArgs(["--apply"])).toThrow(/--apply/);
  });
});

describe("classifyRow", () => {
  it("treats a row with an address and no point as a candidate", () => {
    expect(classifyRow(ROW)).toBe("candidate");
  });

  it("treats a row with both values as complete, even when the point is 0,0", () => {
    expect(classifyRow({ ...ROW, latitude: "7.8804000", longitude: "98.3923000" })).toBe("complete");
    expect(classifyRow({ ...ROW, latitude: "0.0000000", longitude: 0 })).toBe("complete");
  });

  it.each([[{ latitude: "7.88", longitude: null }], [{ latitude: null, longitude: "98.39" }]])(
    "treats a half point %j as a half point",
    (point) => {
      expect(classifyRow({ ...ROW, ...point })).toBe("halfPoint");
    }
  );

  it.each([[{ street: "", postalcode: "", city: "" }], [{ street: "  ", postalcode: null, city: " " }]])(
    "treats a row without street, postal code and city as having no address",
    (empty) => {
      expect(classifyRow({ ...ROW, ...empty })).toBe("noAddress");
    }
  );

  it("accepts a city alone as an address", () => {
    expect(classifyRow({ ...ROW, street: "", postalcode: "" })).toBe("candidate");
  });
});

describe("toGeocodeInput", () => {
  it("maps the column names to the names geocodeAddress reads", () => {
    expect(toGeocodeInput(ROW)).toEqual({
      street: "Patak Soi 2",
      houseNumber: 11,
      postalCode: "83100",
      city: "Phuket",
      country: "Thailand",
    });
  });
});

describe("isValidPoint", () => {
  it.each([
    [POINT],
    [{ latitude: 90, longitude: 180 }],
    [{ latitude: -90, longitude: -180 }],
    [{ latitude: 0, longitude: 0 }],
  ])("accepts %j", (point) => expect(isValidPoint(point)).toBe(true));

  it.each([
    [null],
    [undefined],
    [{ latitude: 90.01, longitude: 0 }],
    [{ latitude: 0, longitude: -180.01 }],
    [{ latitude: Number.NaN, longitude: 0 }],
    [{ latitude: 0, longitude: Infinity }],
    [{ latitude: "7.88", longitude: 98.39 }],
    [{ latitude: 7.88 }],
  ])("rejects %j", (point) => expect(isValidPoint(point)).toBe(false));
});

describe("createThrottle", () => {
  const buildClock = () => {
    let time = 10_000;
    const sleeps = [];
    return {
      sleeps,
      now: () => time,
      sleep: async (ms) => {
        sleeps.push(ms);
        time += ms;
      },
      advance: (ms) => {
        time += ms;
      },
    };
  };

  it("does not wait before the first request", async () => {
    const clock = buildClock();
    await createThrottle({ minIntervalMs: MIN_REQUEST_INTERVAL_MS, ...clock })();
    expect(clock.sleeps).toEqual([]);
  });

  it("keeps at least the interval between two requests that follow each other at once", async () => {
    const clock = buildClock();
    const wait = createThrottle({ minIntervalMs: 1100, ...clock });
    await wait();
    await wait();
    await wait();
    expect(clock.sleeps).toEqual([1100, 1100]);
  });

  it("waits only for what is left of the interval", async () => {
    const clock = buildClock();
    const wait = createThrottle({ minIntervalMs: 1100, ...clock });
    await wait();
    clock.advance(400);
    await wait();
    expect(clock.sleeps).toEqual([700]);
  });

  it("waits nothing when the interval has already passed", async () => {
    const clock = buildClock();
    const wait = createThrottle({ minIntervalMs: 1100, ...clock });
    await wait();
    clock.advance(5000);
    await wait();
    expect(clock.sleeps).toEqual([]);
  });

  // The policy of Nominatim is one request per second. The interval has a margin on top of it.
  it("uses an interval of more than one second", () => {
    expect(MIN_REQUEST_INTERVAL_MS).toBeGreaterThan(1000);
  });
});

describe("createThrottledFetch", () => {
  const build = (respond) => {
    const order = [];
    const fetchImpl = jest.fn(async (...args) => {
      order.push("fetch");
      return respond(...args);
    });
    const throttle = jest.fn(async () => order.push("wait"));
    return { order, fetchImpl, ...createThrottledFetch({ fetchImpl, throttle }) };
  };

  it("waits for the throttle before every request and passes the request through", async () => {
    const response = { ok: true, status: 200 };
    const { order, fetchImpl, fetch } = build(() => response);

    await expect(fetch("https://example.test", { headers: { a: "b" } })).resolves.toBe(response);
    await fetch("https://example.test/2");

    expect(order).toEqual(["wait", "fetch", "wait", "fetch"]);
    expect(fetchImpl).toHaveBeenCalledWith("https://example.test", { headers: { a: "b" } });
  });

  it.each([429, 403])("records that it is blocked when the answer is %s", async (status) => {
    const { fetch, state } = build(() => ({ ok: false, status }));

    await fetch("https://example.test");

    expect(state.blockedStatus).toBe(status);
  });

  it("counts other failed answers and network errors without calling it a block", async () => {
    const { fetch, state } = build((url) => {
      if (url.endsWith("/down")) throw new Error("network down");
      return { ok: false, status: 503 };
    });

    await fetch("https://example.test/a");
    await expect(fetch("https://example.test/down")).rejects.toThrow("network down");

    expect(state.requestErrors).toBe(2);
    expect(state.blockedStatus).toBeNull();
  });

  it("does not count a good answer as an error", async () => {
    const { fetch, state } = build(() => ({ ok: true, status: 200 }));
    await fetch("https://example.test");
    expect(state).toEqual({ blockedStatus: null, requestErrors: 0 });
  });
});

describe("processRow", () => {
  const build = ({ point = POINT, written = true } = {}) => ({
    geocode: jest.fn(async () => point),
    writeCoordinates: jest.fn(async () => written),
  });

  it("writes the point of a candidate in commit mode", async () => {
    const deps = build();

    const result = await processRow(ROW, { ...deps, commit: true });

    expect(result).toEqual({ outcome: "written", point: POINT });
    expect(deps.geocode).toHaveBeenCalledWith(toGeocodeInput(ROW));
    expect(deps.writeCoordinates).toHaveBeenCalledWith("property-1", POINT);
  });

  // The dry run is the default. It looks up the point, and it never writes.
  it("writes nothing in a dry run, and says what it would write", async () => {
    const deps = build();

    const result = await processRow(ROW, { ...deps, commit: false });

    expect(result).toEqual({ outcome: "wouldWrite", point: POINT });
    expect(deps.writeCoordinates).not.toHaveBeenCalled();
  });

  it.each([[null], [{ latitude: 95, longitude: 10 }], [{ latitude: 10, longitude: 190 }]])(
    "reports not found, and writes nothing, when the geocoder answers %j",
    async (point) => {
      const deps = build({ point });

      const result = await processRow(ROW, { ...deps, commit: true });

      expect(result).toEqual({ outcome: "notFound" });
      expect(deps.writeCoordinates).not.toHaveBeenCalled();
    }
  );

  it("skips a row that was filled meanwhile, as the guarded update changed nothing", async () => {
    const deps = build({ written: false });

    const result = await processRow(ROW, { ...deps, commit: true });

    expect(result).toMatchObject({ outcome: "skipped" });
  });

  it.each([
    ["a complete point", { latitude: "7.88", longitude: "98.39" }],
    ["a half point", { latitude: "7.88", longitude: null }],
    ["no address", { street: "", postalcode: "", city: "" }],
  ])("skips a row with %s without a geocode call or a write", async (_label, change) => {
    const deps = build();

    const result = await processRow({ ...ROW, ...change }, { ...deps, commit: true });

    expect(result).toMatchObject({ outcome: "skipped" });
    expect(deps.geocode).not.toHaveBeenCalled();
    expect(deps.writeCoordinates).not.toHaveBeenCalled();
  });
});

describe("fillNullCoordinates", () => {
  it("updates only the row of that property, and only while both values are still null", async () => {
    const { query, calls } = buildQuery({ affected: 1 });

    const written = await fillNullCoordinates({ createQueryBuilder: () => query }, "property-1", POINT);

    expect(written).toBe(true);
    expect(calls).toEqual(
      expect.arrayContaining([
        ["update", Property_Location],
        ["set", { latitude: POINT.latitude, longitude: POINT.longitude }],
        ["where", "property_id = :propertyId", { propertyId: "property-1" }],
        ["andWhere", "latitude IS NULL"],
        ["andWhere", "longitude IS NULL"],
      ])
    );
  });

  it("reports that nothing was written when the guard excluded the row", async () => {
    const { query } = buildQuery({ affected: 0 });
    await expect(fillNullCoordinates({ createQueryBuilder: () => query }, "property-1", POINT)).resolves.toBe(false);
  });

  it("reports that nothing was written when the driver gives no count", async () => {
    const { query } = buildQuery(undefined);
    await expect(fillNullCoordinates({ createQueryBuilder: () => query }, "property-1", POINT)).resolves.toBe(false);
  });
});

describe("selectCandidates", () => {
  const select = async (options) => {
    const { query, calls } = buildQuery([ROW]);
    const client = { getRepository: jest.fn(() => ({ createQueryBuilder: () => query })) };
    const rows = await selectCandidates(client, options);
    return { rows, calls, client };
  };

  it("selects rows missing latitude or longitude, in a stable order", async () => {
    const { rows, calls, client } = await select({ limit: null, after: "" });

    expect(rows).toEqual([ROW]);
    expect(client.getRepository).toHaveBeenCalledWith(Property_Location);
    expect(calls).toEqual(
      expect.arrayContaining([
        ["where", "(pl.latitude IS NULL OR pl.longitude IS NULL)"],
        ["orderBy", "pl.property_id", "ASC"],
      ])
    );
    expect(calls.map(([name]) => name)).not.toContain("limit");
    expect(calls.map(([name]) => name)).not.toContain("andWhere");
  });

  it("continues after the cursor and stops at the limit", async () => {
    const { calls } = await select({ limit: 5, after: "property-9" });

    expect(calls).toEqual(
      expect.arrayContaining([
        ["andWhere", "pl.property_id > :after", { after: "property-9" }],
        ["limit", 5],
      ])
    );
  });
});

describe("selectPropertiesWithoutLocation", () => {
  it("lists the properties that have no location row, with id, title and status", async () => {
    const listed = [{ id: "property-7", title: "Villa Malee", status: "ACTIVE" }];
    const { query, calls } = buildQuery(listed);
    const client = { getRepository: jest.fn(() => ({ createQueryBuilder: () => query })) };

    await expect(selectPropertiesWithoutLocation(client)).resolves.toBe(listed);

    expect(calls).toEqual(
      expect.arrayContaining([
        ["select", ["property.id", "property.title", "property.status"]],
        ["leftJoin", "property_location", "pl", "pl.property_id = property.id"],
        ["where", "pl.property_id IS NULL"],
        ["orderBy", "property.id", "ASC"],
      ])
    );
  });
});

describe("backfillRows", () => {
  const rows = [
    { ...ROW, property_id: "a" },
    { ...ROW, property_id: "b" },
    { ...ROW, property_id: "c" },
    { ...ROW, property_id: "d", latitude: "1", longitude: null },
  ];

  const run = async ({ geocode, commit = false, limit = null, isBlocked = () => false, writeCoordinates } = {}) =>
    backfillRows(rows, {
      commit,
      limit,
      geocode: geocode ?? jest.fn(async ({ city }) => (city === "Phuket" ? POINT : null)),
      writeCoordinates: writeCoordinates ?? jest.fn(async () => true),
      isBlocked,
      onRow: jest.fn(),
    });

  it("counts a dry run as geocoded and written nothing", async () => {
    const writeCoordinates = jest.fn();
    const summary = await run({ writeCoordinates });

    expect(summary.counts).toEqual({ checked: 4, geocoded: 3, written: 0, notFound: 0, skipped: 1 });
    expect(writeCoordinates).not.toHaveBeenCalled();
    expect(summary.complete).toBe(true);
    expect(summary.cursor).toBe("d");
  });

  it("counts written rows in commit mode", async () => {
    const summary = await run({ commit: true });
    expect(summary.counts).toMatchObject({ geocoded: 3, written: 3, skipped: 1 });
  });

  it("counts a point that was not found, and keeps going", async () => {
    const geocode = jest.fn(async (input) => (input.street === "Patak Soi 2" ? null : POINT));
    const summary = await run({ geocode });
    expect(summary.counts).toMatchObject({ checked: 4, notFound: 3, geocoded: 0, skipped: 1 });
  });

  it("is not complete when the batch is as large as the limit, and gives the cursor to continue", async () => {
    const full = await backfillRows(rows.slice(0, 2), {
      commit: false,
      limit: 2,
      geocode: async () => POINT,
      writeCoordinates: async () => true,
      isBlocked: () => false,
      onRow: () => {},
    });
    expect(full).toMatchObject({ complete: false, cursor: "b" });
  });

  it("stops when the geocoder blocks us, without counting the row that was blocked", async () => {
    let calls = 0;
    const geocode = jest.fn(async () => {
      calls += 1;
      return calls === 1 ? POINT : null;
    });
    const summary = await run({ geocode, isBlocked: () => calls >= 2 });

    expect(geocode).toHaveBeenCalledTimes(2);
    expect(summary.counts.checked).toBe(1);
    expect(summary.counts.notFound).toBe(0);
    expect(summary.blocked).toBe(true);
    expect(summary.complete).toBe(false);
    expect(summary.cursor).toBe("a");
  });

  it("gives an empty cursor when nothing was checked", async () => {
    const summary = await backfillRows([], {
      commit: false,
      limit: null,
      geocode: jest.fn(),
      writeCoordinates: jest.fn(),
      isBlocked: () => false,
      onRow: () => {},
    });
    expect(summary).toMatchObject({ cursor: "", complete: true });
  });
});

describe("buildReport", () => {
  const counts = { checked: 4, geocoded: 2, written: 2, notFound: 1, skipped: 1 };
  const base = {
    counts,
    commit: true,
    complete: true,
    blocked: false,
    cursor: "d",
    requestErrors: 0,
    withoutLocation: [{ id: "property-7", title: "Villa Malee", status: "ACTIVE" }],
  };

  it("reports every count on one line", () => {
    const report = buildReport(base).join("\n");
    expect(report).toContain(
      "Finished commit. checked=4 geocoded=2 written=2 notFound=1 skipped=1 requestErrors=0 noLocationRow=1"
    );
  });

  it("lists the properties without a location row with id, title and status", () => {
    expect(buildReport(base).join("\n")).toContain('no location row: property-7 "Villa Malee" (ACTIVE)');
  });

  it("says that nothing was written in a dry run", () => {
    const report = buildReport({ ...base, commit: false }).join("\n");
    expect(report).toContain("Finished dry run.");
    expect(report).toContain("Nothing was written. Run again with --commit to write.");
  });

  it("does not say that nothing was written after a commit", () => {
    expect(buildReport(base).join("\n")).not.toContain("Nothing was written");
  });

  it("tells how to continue when the batch is not complete", () => {
    const report = buildReport({ ...base, complete: false }).join("\n");
    expect(report).toContain("--commit --after d");
  });

  it("tells how to continue after a dry run without --commit", () => {
    const report = buildReport({ ...base, commit: false, complete: false }).join("\n");
    expect(report).toContain("--after d");
    expect(report).not.toContain("--commit --after");
  });

  it("explains a block and does not claim the run is complete", () => {
    const report = buildReport({ ...base, complete: false, blocked: true, blockedStatus: 429 }).join("\n");
    expect(report).toContain("Stopped: Nominatim answered 429");
    expect(report).toContain("--after d");
  });

  // A block on the first row leaves no cursor. A dangling "--after" would be rejected by parseArgs.
  it.each([
    [true, "run the same command again with --commit"],
    [false, "run the same command again"],
  ])("does not print an empty cursor when nothing was checked (commit=%s)", (commit, expected) => {
    const report = buildReport({
      ...base,
      commit,
      complete: false,
      blocked: true,
      blockedStatus: 429,
      cursor: "",
    }).join("\n");
    expect(report).toContain(expected);
    expect(report).not.toMatch(/--after\s*$/m);
  });

  it("skips the list when the properties without a location row were not asked for", () => {
    const report = buildReport({ ...base, withoutLocation: null }).join("\n");
    expect(report).not.toContain("noLocationRow");
    expect(report).not.toContain("no location row:");
  });
});
