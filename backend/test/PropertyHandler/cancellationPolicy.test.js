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
  const buildService = (existingRules = []) => {
    const calls = [];
    const service = new PropertyService();
    service.propertyRuleRepository = {
      getRulesByPropertyId: jest.fn(async () => existingRules),
      upsertRuleByPropertyId: jest.fn(async (propertyId, rule, value) => {
        calls.push({ propertyId, rule, value });
      }),
    };
    return { service, calls };
  };

  it("turns on the chosen policy before turning off the other ones", async () => {
    const { service, calls } = buildService([
      { rule: "CancellationPolicy:Flexible", value: true },
      { rule: "CancellationPolicy:Firm", value: false },
      { rule: "SmokingAllowed", value: false },
    ]);

    await service.updateCancellationPolicy("property-1", "semi-strict");

    expect(calls).toEqual([
      { propertyId: "property-1", rule: "CancellationPolicy:Semi-strict", value: true },
      { propertyId: "property-1", rule: "CancellationPolicy:Flexible", value: false },
      { propertyId: "property-1", rule: "CancellationPolicy:Firm", value: false },
    ]);
  });

  it("does not turn off the chosen policy when it is already saved", async () => {
    const { service, calls } = buildService([{ rule: "CancellationPolicy:Strict", value: true }]);

    await service.updateCancellationPolicy("property-1", "strict");

    expect(calls).toEqual([{ propertyId: "property-1", rule: "CancellationPolicy:Strict", value: true }]);
  });

  it("keeps the old policy on when saving the new one fails", async () => {
    const { service } = buildService([{ rule: "CancellationPolicy:Flexible", value: true }]);
    service.propertyRuleRepository.upsertRuleByPropertyId.mockRejectedValueOnce(new Error("write failed"));

    await expect(service.updateCancellationPolicy("property-1", "firm")).rejects.toThrow("write failed");
    expect(service.propertyRuleRepository.upsertRuleByPropertyId).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown policy with a 400 and writes nothing", async () => {
    const { service, calls } = buildService([{ rule: "CancellationPolicy:Flexible", value: true }]);

    const error = await service.updateCancellationPolicy("property-1", "lenient").catch((caught) => caught);

    expect(error).toBeInstanceOf(TypeException);
    expect(error.statusCode).toBe(400);
    expect(calls).toEqual([]);
  });

  it("does nothing without a policy", async () => {
    const { service, calls } = buildService();

    await service.updateCancellationPolicy("property-1", undefined);

    expect(service.propertyRuleRepository.getRulesByPropertyId).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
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
