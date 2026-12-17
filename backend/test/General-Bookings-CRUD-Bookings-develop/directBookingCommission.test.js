import { directBookingCommission } from "../../functions/.shared/directBookingCommission.js";
import DirectBookingCommissionService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/directBookingCommissionService.js";

describe("direct booking commission", () => {
  test.each([
    ["essentials", "0.0490", 11760],
    ["elite", "0.0450", 10800],
    [null, "0.0490", 11760],
  ])("charges the %s plan its rate on the accommodation amount", (plan, rate, amountCents) => {
    expect(directBookingCommission({ plan, commissionableCents: 240000 })).toEqual({
      rate,
      commissionableCents: 240000,
      amountCents,
    });
  });

  test("stays exact for the largest amount", () => {
    expect(directBookingCommission({ plan: "elite", commissionableCents: 9007199254740966 }).amountCents).toBe(
      405323966463343
    );
  });

  test("rounds half a cent up and keeps whole cents", () => {
    expect(directBookingCommission({ plan: "essentials", commissionableCents: 1500 }).amountCents).toBe(74);
    expect(directBookingCommission({ plan: "elite", commissionableCents: 1000 }).amountCents).toBe(45);
    expect(directBookingCommission({ plan: "elite", commissionableCents: 10 }).amountCents).toBe(0);
  });

  test.each([null, undefined, "", " ", false, [1500], -1, 1.5, "abc", Number.MAX_SAFE_INTEGER + 1])(
    "refuses %p as an amount",
    (cents) => {
      expect(() => directBookingCommission({ plan: "elite", commissionableCents: cents })).toThrow(RangeError);
    }
  );

  test.each([
    ["elite", "0.0450"],
    ["essentials", "0.0490"],
    [null, "0.0490"],
  ])("uses the host's current website plan (%s)", async (plan, rate) => {
    const websitePlanRepository = { findCurrentPlanName: jest.fn(async () => plan) };
    const service = new DirectBookingCommissionService({ websitePlanRepository });

    const commission = await service.forHost("host-1", "240000");

    expect(websitePlanRepository.findCurrentPlanName).toHaveBeenCalledWith("host-1");
    expect(commission).toMatchObject({ rate, commissionableCents: 240000 });
  });
});
