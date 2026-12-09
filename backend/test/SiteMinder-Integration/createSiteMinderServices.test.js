import { describe, expect, jest, test } from "@jest/globals";
import { createSiteMinderServices } from "../../functions/SiteMinder-Integration/business/createSiteMinderServices.js";
import { SiteMinderReservationsReader } from "../../functions/SiteMinder-Integration/business/siteMinderReservationsReader.js";
import { SiteMinderReservationSync } from "../../functions/SiteMinder-Integration/business/siteMinderReservationSync.js";
import { SITEMINDER_BOOKING_PROFILE } from "../../functions/SiteMinder-Integration/util/reservationBookings.js";
import { SiteMinderAvailabilityWorker } from "../../functions/SiteMinder-Integration/business/siteMinderAvailabilityWorker.js";
import { SiteMinderFullSync } from "../../functions/SiteMinder-Integration/business/siteMinderFullSync.js";
import { SiteMinderOutboxQueueRepository } from "../../functions/SiteMinder-Integration/data/siteMinderOutboxQueueRepository.js";
import { VillaAvailabilityRepository } from "../../functions/SiteMinder-Integration/data/villaAvailabilityRepository.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

describe("createSiteMinderServices", () => {
  test("gives a reservations reader that logs in with the PMS code and the secret", async () => {
    const secretRepository = { getCredentials: jest.fn(async () => ({ username: "user", password: "pass" })) };

    const services = await createSiteMinderServices({ env: { SITEMINDER_PMS_CODE: "PMSXTEST" }, secretRepository });

    expect(services.reservations).toBeInstanceOf(SiteMinderReservationsReader);
    expect(services.reservations.soapClient).toMatchObject({ pmsCode: "PMSXTEST", username: "user", password: "pass" });
  });

  test("gives a reservation sync that saves bookings with the SiteMinder profile in the configured currency", async () => {
    const secretRepository = { getCredentials: jest.fn(async () => ({ username: "user", password: "pass" })) };

    const services = await createSiteMinderServices({
      env: { SITEMINDER_PMS_CODE: "PMSXTEST", SITEMINDER_CURRENCY: "USD" },
      secretRepository,
    });

    expect(services.reservationSync).toBeInstanceOf(SiteMinderReservationSync);
    expect(services.reservationSync.reader).toBe(services.reservations);
    expect(services.reservationSync.importer.bookings.profile).toBe(SITEMINDER_BOOKING_PROFILE);
    expect(services.reservationSync.importer.currency).toBe("USD");
  });

  test.each([["true", true], ["false", false]])("gives the mapping a full sync that follows SITEMINDER_AVAILABILITY_ENABLED=%s", async (value, enabled) => {
    const secretRepository = { getCredentials: jest.fn(async () => ({ username: "user", password: "pass" })) };

    const { fullSync, mapping } = await createSiteMinderServices({
      env: { SITEMINDER_PMS_CODE: "PMSXTEST", SITEMINDER_AVAILABILITY_ENABLED: value },
      secretRepository,
    });

    expect(fullSync).toBeInstanceOf(SiteMinderFullSync);
    expect(mapping.fullSync).toBe(fullSync);
    expect(fullSync.queue.writer.isEnabled()).toBe(enabled);
  });

  test("gives an availability worker with everything it calls", async () => {
    const secretRepository = { getCredentials: jest.fn(async () => ({ username: "user", password: "pass" })) };

    const { availabilityWorker, inventory } = await createSiteMinderServices({ env: { SITEMINDER_PMS_CODE: "PMSXTEST" }, secretRepository });

    expect(availabilityWorker).toBeInstanceOf(SiteMinderAvailabilityWorker);
    expect(availabilityWorker.queue).toBeInstanceOf(SiteMinderOutboxQueueRepository);
    expect(availabilityWorker.villas).toBeInstanceOf(VillaAvailabilityRepository);
    expect(availabilityWorker.inventory).toBe(inventory);
    expect(availabilityWorker.locks.tryAcquireLock).toEqual(expect.any(Function));
    expect(availabilityWorker.locks.releaseLock).toEqual(expect.any(Function));
    expect(availabilityWorker.props.listActiveByDomitsPropertyId).toEqual(expect.any(Function));
    expect(availabilityWorker.accounts.getById).toEqual(expect.any(Function));
    expect(availabilityWorker.roomTypes.listByAccountId).toEqual(expect.any(Function));
  });
});
