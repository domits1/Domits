import { describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { PropertyController } from "../../functions/PropertyHandler/controller/propertyController.js";
import { PropertyService } from "../../functions/PropertyHandler/business/service/propertyService.js";
import { PropertyRuleRepository } from "../../functions/PropertyHandler/data/repository/propertyRuleRepository.js";
import { TypeException } from "../../functions/PropertyHandler/util/exception/TypeException.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const POLICY_IDS = [
  "flexible",
  "moderate",
  "limited",
  "firm",
  "semi-strict",
  "strict",
  "super-strict",
  "non-refundable",
];

describe("PropertyController validateCancellationPolicyPayload", () => {
  const controller = new PropertyController();

  it.each(POLICY_IDS)("accepts %s", (policyId) => {
    expect(controller.validateCancellationPolicyPayload(policyId)).toBeNull();
  });

  it("accepts a missing policy", () => {
    expect(controller.validateCancellationPolicyPayload(undefined)).toBeNull();
  });

  it("accepts the policy name in another casing or with spaces", () => {
    expect(controller.validateCancellationPolicyPayload("Semi strict")).toBeNull();
    expect(controller.validateCancellationPolicyPayload("NON_REFUNDABLE")).toBeNull();
  });

  it.each(["", "   ", "anything", "CancellationPolicy:Flexible", "constructor", 5, null, {}])(
    "refuses %p",
    (value) => {
      expect(controller.validateCancellationPolicyPayload(value)).toMatch(/^Cancellation policy must be one of/);
    }
  );
});

describe("PropertyService updateCancellationPolicy", () => {
  const buildService = () => {
    const service = new PropertyService();
    service.propertyRuleRepository = { setActiveCancellationPolicy: jest.fn(async () => undefined) };
    return service;
  };

  it("switches the property to the chosen policy", async () => {
    const service = buildService();

    await service.updateCancellationPolicy("property-1", "Semi strict");

    expect(service.propertyRuleRepository.setActiveCancellationPolicy).toHaveBeenCalledWith(
      "property-1",
      "CancellationPolicy:Semi-strict"
    );
  });

  it("refuses an unknown policy with a 400 and writes nothing", async () => {
    const service = buildService();

    const error = await service.updateCancellationPolicy("property-1", "lenient").catch((caught) => caught);

    expect(error).toBeInstanceOf(TypeException);
    expect(error.statusCode).toBe(400);
    expect(service.propertyRuleRepository.setActiveCancellationPolicy).not.toHaveBeenCalled();
  });

  it("does nothing without a policy", async () => {
    const service = buildService();

    await service.updateCancellationPolicy("property-1", undefined);

    expect(service.propertyRuleRepository.setActiveCancellationPolicy).not.toHaveBeenCalled();
  });
});

describe("PropertyService updatePropertyOverview saving rules and a cancellation policy", () => {
  const buildService = () => {
    const service = new PropertyService();
    service.getBasePropertyInfo = jest.fn(async () => ({ id: "property-1", subtitle: "" }));
    service.propertyRepository = { updatePropertyOverview: jest.fn(async () => ({ id: "property-1" })) };
    service.updateRules = jest.fn(async () => undefined);
    service.updateCancellationPolicy = jest.fn(async () => undefined);
    return service;
  };
  const rules = [
    { rule: "CancellationPolicy:Flexible", value: false },
    { rule: "CancellationPolicy:Non-refundable", value: true },
    { rule: "SmokingAllowed", value: false },
  ];

  it("saves the policy once, not also as part of the rules", async () => {
    const service = buildService();

    await service.updatePropertyOverview("property-1", "Title", "Description", undefined, {
      rules,
      cancellationPolicy: "non-refundable",
    });

    expect(service.updateRules).toHaveBeenCalledWith("property-1", [{ rule: "SmokingAllowed", value: false }]);
    expect(service.updateCancellationPolicy).toHaveBeenCalledWith("property-1", "non-refundable");
  });

  it("still saves every rule when no policy is chosen", async () => {
    const service = buildService();

    await service.updatePropertyOverview("property-1", "Title", "Description", undefined, { rules });

    expect(service.updateRules).toHaveBeenCalledWith("property-1", rules);
    expect(service.updateCancellationPolicy).not.toHaveBeenCalled();
  });
});

describe("PropertyRuleRepository setActiveCancellationPolicy", () => {
  const buildRepository = () => {
    const transactionManager = { name: "transaction" };
    const client = { transaction: jest.fn(async (work) => work(transactionManager)) };
    Database.getInstance.mockResolvedValue(client);
    const repository = new PropertyRuleRepository();
    const calls = [];
    repository.upsertRuleByPropertyId = jest.fn(async (propertyId, rule, value, manager) => {
      calls.push({ propertyId, rule, value, manager });
    });
    return { repository, client, transactionManager, calls };
  };

  it("turns on the chosen policy first, then turns the other 7 off, all in one transaction", async () => {
    const { repository, client, transactionManager, calls } = buildRepository();

    await repository.setActiveCancellationPolicy("property-1", "CancellationPolicy:Firm");

    expect(client.transaction).toHaveBeenCalledTimes(1);
    expect(calls[0]).toEqual({
      propertyId: "property-1",
      rule: "CancellationPolicy:Firm",
      value: true,
      manager: transactionManager,
    });
    expect(calls.slice(1).map((call) => [call.rule, call.value])).toEqual([
      ["CancellationPolicy:Flexible", false],
      ["CancellationPolicy:Moderate", false],
      ["CancellationPolicy:Limited", false],
      ["CancellationPolicy:Semi-strict", false],
      ["CancellationPolicy:Strict", false],
      ["CancellationPolicy:Super-strict", false],
      ["CancellationPolicy:Non-refundable", false],
    ]);
    expect(calls.every((call) => call.manager === transactionManager)).toBe(true);
  });

  it("turns nothing off when turning the chosen policy on fails", async () => {
    const { repository } = buildRepository();
    repository.upsertRuleByPropertyId.mockRejectedValueOnce(new Error("write failed"));

    await expect(repository.setActiveCancellationPolicy("property-1", "CancellationPolicy:Firm")).rejects.toThrow(
      "write failed"
    );
    expect(repository.upsertRuleByPropertyId).toHaveBeenCalledTimes(1);
  });
});

describe("PropertyService getCancellationPolicy", () => {
  const buildService = (rules) => {
    const service = new PropertyService();
    service.propertyRuleRepository = { getRulesByPropertyId: jest.fn(async () => rules) };
    return service;
  };

  it("returns the policy that is switched on, not the first policy row", async () => {
    const service = buildService([
      { rule: "CancellationPolicy:Flexible", value: false },
      { rule: "CancellationPolicy:Firm", value: true },
    ]);

    await expect(service.getCancellationPolicy("property-1")).resolves.toEqual({
      policy_type: "Firm",
      property_id: "property-1",
    });
  });

  it("reads a policy stored as text", async () => {
    const service = buildService([
      { rule: "CancellationPolicy:Flexible", value: "" },
      { rule: "CancellationPolicy:Super-strict", value: "true" },
    ]);

    await expect(service.getCancellationPolicy("property-1")).resolves.toEqual({
      policy_type: "Super-strict",
      property_id: "property-1",
    });
  });

  it("returns null when no policy is switched on", async () => {
    const service = buildService([{ rule: "CancellationPolicy:Flexible", value: false }]);

    await expect(service.getCancellationPolicy("property-1")).resolves.toBeNull();
  });
});

describe("PropertyRuleRepository cancellation policy rule definitions", () => {
  const buildClient = (rulesRows = []) => {
    const builder = {
      select: () => builder,
      addSelect: () => builder,
      from: () => builder,
      where: () => builder,
      getRawOne: async () => rulesRows[0] || undefined,
      getRawMany: async () => rulesRows,
    };
    return { createQueryBuilder: () => builder };
  };

  it("knows a new policy rule that is not in the rules table yet", async () => {
    Database.getInstance.mockResolvedValue(buildClient());
    const repository = new PropertyRuleRepository();

    await expect(repository.getRuleById("CancellationPolicy:Super-strict")).resolves.toEqual({
      rule: "CancellationPolicy:Super-strict",
      value_type: "text",
    });
  });

  it("does not make up a rule for any other CancellationPolicy name", async () => {
    Database.getInstance.mockResolvedValue(buildClient());
    const repository = new PropertyRuleRepository();

    await expect(repository.getRuleById("CancellationPolicy:Lenient")).resolves.toBeNull();
    await expect(repository.upsertRuleByPropertyId("property-1", "CancellationPolicy:Lenient", true)).rejects.toThrow(
      "Unknown policy rule: CancellationPolicy:Lenient"
    );
  });

  it("adds missing known policy rules to the definition map, and only those", async () => {
    const repository = new PropertyRuleRepository();

    const map = await repository.getRuleDefinitionsByNames(buildClient([{ rule: "SmokingAllowed", value_type: "boolean" }]), [
      "SmokingAllowed",
      "CancellationPolicy:Limited",
      "CancellationPolicy:Lenient",
    ]);

    expect([...map.keys()]).toEqual(["SmokingAllowed", "CancellationPolicy:Limited"]);
    expect(map.get("CancellationPolicy:Limited")).toEqual({ rule: "CancellationPolicy:Limited", value_type: "text" });
  });
});
