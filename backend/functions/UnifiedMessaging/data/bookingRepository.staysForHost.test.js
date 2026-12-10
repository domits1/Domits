jest.mock("../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("../.shared/integrations/ORM/index.js").default;
const BookingRepository = require("./bookingRepository.js").default;

describe("BookingRepository.findStaysForHost", () => {
  let queryBuilder;

  beforeEach(() => {
    jest.clearAllMocks();
    queryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getMany: jest.fn(),
    };
    Database.getInstance.mockResolvedValue({
      getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => queryBuilder) })),
    });
  });

  test("returns the host's stays that have not ended long ago and are not cancelled, with the guest phone", async () => {
    queryBuilder.getMany.mockResolvedValue([
      { id: "booking-1", guestid: "guest-1", hostid: "host-1", property_id: "property-1", guest_phone: "+31612345678" },
    ]);

    const stays = await new BookingRepository().findStaysForHost({ hostId: "host-1", departedAfter: 1000, limit: 50 });

    expect(stays).toEqual([
      expect.objectContaining({ id: "booking-1", guestid: "guest-1", guest_phone: "+31612345678" }),
    ]);
    expect(queryBuilder.addSelect).toHaveBeenCalledWith("booking.guest_phone");
    expect(queryBuilder.where).toHaveBeenCalledWith("booking.hostid = :hostId", { hostId: "host-1" });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith("booking.departuredate >= :departedAfter", {
      departedAfter: 1000,
    });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith("booking.status NOT IN (:...closedStatuses)", {
      closedStatuses: ["Cancelled", "Declined", "Failed"],
    });
    expect(queryBuilder.orderBy).toHaveBeenCalledWith("booking.arrivaldate", "ASC");
    expect(queryBuilder.limit).toHaveBeenCalledWith(50);
  });

  test("does not query without a host", async () => {
    await expect(
      new BookingRepository().findStaysForHost({ hostId: null, departedAfter: 1000, limit: 50 })
    ).resolves.toEqual([]);
    expect(Database.getInstance).not.toHaveBeenCalled();
  });
});
