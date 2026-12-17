const mockDatabase = {
  getInstance: jest.fn(),
};

jest.mock("database", () => ({
  __esModule: true,
  default: mockDatabase,
  getInstance: mockDatabase.getInstance,
}));

const PropertyRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/propertyRepository.js").default;

const createClient = (rows) => {
  const calls = { andWhere: [] };
  const builder = {
    select: () => builder,
    addSelect: () => builder,
    from: () => builder,
    where: () => builder,
    andWhere: (condition, parameters) => {
      calls.andWhere.push({ condition, parameters });
      return builder;
    },
    getRawMany: jest.fn().mockResolvedValue(rows),
  };
  return { client: { createQueryBuilder: () => builder }, calls };
};

describe("PropertyRepository getCancellationPolicyByPropertyId", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test("reads a policy switched on in value_new, the way the host editor saves it", async () => {
    const { client } = createClient([{ rule: "CancellationPolicy:Semi-strict", value_new: "true" }]);
    mockDatabase.getInstance.mockResolvedValue(client);

    await expect(new PropertyRepository().getCancellationPolicyByPropertyId("property-1")).resolves.toBe(
      "Semi-strict"
    );
  });

  test("still reads an older policy switched on in value", async () => {
    const { client } = createClient([{ rule: "CancellationPolicy:Moderate", value_new: null }]);
    mockDatabase.getInstance.mockResolvedValue(client);

    await expect(new PropertyRepository().getCancellationPolicyByPropertyId("property-1")).resolves.toBe("Moderate");
  });

  test("prefers the value_new policy when an older value row is also on", async () => {
    const { client } = createClient([
      { rule: "CancellationPolicy:Flexible", value_new: null },
      { rule: "CancellationPolicy:Firm", value_new: "true" },
    ]);
    mockDatabase.getInstance.mockResolvedValue(client);

    await expect(new PropertyRepository().getCancellationPolicyByPropertyId("property-1")).resolves.toBe("Firm");
  });

  test("returns null when no policy is switched on", async () => {
    const { client, calls } = createClient([]);
    mockDatabase.getInstance.mockResolvedValue(client);

    await expect(new PropertyRepository().getCancellationPolicyByPropertyId("property-1")).resolves.toBeNull();
    expect(calls.andWhere).toContainEqual({
      condition: "(pr.value = :value OR pr.value_new = :valueNew)",
      parameters: { value: true, valueNew: "true" },
    });
  });
});
