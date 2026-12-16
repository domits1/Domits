# SiteMinder pmsXchange (#603)

Domits acts as the PMS. pmsXchange is SiteMinder's API for that: Domits sends ARI (availability, restrictions, rates) to SiteMinder, and SiteMinder delivers reservations to Domits.

Docs: https://developer.siteminder.com/pmsxchange-api

## What is built

| Part | File | Direction | Protocol |
| ---- | ---- | --------- | -------- |
| Rooms and Rates (room types and rate plans of a hotel) | `data/siteMinderRestClient.js`, `util/roomRates.js` | SiteMinder -> Domits | REST/JSON |
| SOAP transport (envelope, login, answer, retryable or not) | `data/siteMinderSoapClient.js`, `util/otaXml.js` | both | SOAP 1.1 |
| Availability | `util/availabilityMessage.js`, `business/siteMinderAvailabilityPusher.js` | Domits -> SiteMinder | `OTA_HotelAvailNotifRQ` |
| Restrictions (stop sell, CTA, CTD, min/max stay) | `util/restrictionsMessage.js`, `business/siteMinderRestrictionsPusher.js` | Domits -> SiteMinder | `OTA_HotelAvailNotifRQ` |
| Rates (Per Day Pricing) | `util/ratesMessage.js`, `business/siteMinderRatesPusher.js` | Domits -> SiteMinder | `OTA_HotelRateAmountNotifRQ` |
| Assigning a hotel to a host | `business/siteMinderHotelAssignment.js`, `data/siteMinderHostRepository.js` | SiteMinder -> Domits | REST/JSON, shared tables |
| Mapping | `business/siteMinderMappingService.js` | - | shared tables |
| Host routes: the hotels of a host, and linking a villa | `controller/siteMinderHostController.js`, `business/siteMinderHotelOverview.js`, `util/httpResponse.js` | web app -> Domits | REST/JSON |
| Checked sending | `business/siteMinderInventoryService.js` | Domits -> SiteMinder | - |
| Reading reservations | `util/reservationsMessage.js` | SiteMinder -> Domits | `OTA_ResRetrieveRS` |
| Asking for, confirming and failing reservations | `util/reservationsMessage.js`, `business/siteMinderReservationsReader.js` | both | `OTA_ReadRQ`, `OTA_NotifReportRQ` |
| Saving reservations as Domits bookings | `util/reservationBookings.js`, `business/siteMinderReservationImporter.js` | SiteMinder -> Domits | shared booking import |
| One reservations run: read, save, confirm or fail | `business/siteMinderReservationSync.js` | both | `OTA_ReadRQ`, `OTA_NotifReportRQ` |
| One availability run: the changed villas from `siteminder_ari_outbox` | `business/siteMinderAvailabilityWorker.js`, `util/villaAvailability.js`, `data/siteMinderOutboxQueueRepository.js`, `data/villaAvailabilityRepository.js` | Domits -> SiteMinder | `OTA_HotelAvailNotifRQ` |
| Full sync: queues every night of a villa, when it is linked or by hand | `business/siteMinderFullSync.js`, `data/siteMinderFullSyncRepository.js` | - | - |
| Lambda handler, the tasks `read-reservations`, `push-availability` and `full-sync`, each behind a kill switch, and `assign-hotel` | `index.js` | both | - |

Not built yet: the EventBridge schedules themselves (set up by hand, see `siteminder-reservations-schedule.md` and `siteminder-availability-schedule.md`) and the host screen.

## Receiving reservations

Domits pulls reservations, it does not get them pushed. Pull fits what is already here: the same SOAP client and WS-Security login, and a schedule like the Truvi Lambda. Push would need a public SOAP endpoint in API Gateway. Source: [Reservations Pull](https://developer.siteminder.com/pmsxchange-api/reference/reservations/pull.md).

1. Every 2 to 5 minutes (SiteMinder allows nothing outside that range), Domits sends `OTA_ReadRQ` with `SelectionType="Undelivered"`.
2. SiteMinder answers `OTA_ResRetrieveRS` with zero or more reservations. Each one is `Book`, `Modify` or `Cancel`.
3. Domits creates, changes or cancels the booking.
4. Domits confirms with `OTA_NotifReportRQ`: saved reservations in one message, failed ones with an `Errors` block in another. SiteMinder does not allow both in one message.
5. Domits sends the new availability with `OTA_HotelAvailNotifRQ`.

A reservation that is not confirmed comes back on the next `OTA_ReadRQ`. After 20 reads, or one hour after the first delivery, SiteMinder marks it failed and emails the hotel. That is a fail-safe, not a retry plan: a reservation Domits cannot save must be reported as failed.

`readReservations` reads only what Domits needs from each reservation:

| Field | From |
| ----- | ---- |
| `status` | `@ResStatus` (`Book`, `Modify`, `Cancel`) |
| `siteMinderId` | `UniqueID Type="14"`, the same for every change of the reservation |
| `messageId` | `UniqueID Type="16"`, needed to confirm this delivery |
| `createdAt`, `lastModifiedAt` | `@CreateDateTime` (Book) and `@LastModifyDateTime` (Modify, Cancel), as sent |
| `hotelCode` | `ResGlobalInfo/BasicPropertyInfo`, else the first room |
| `channel` | the primary `BookingChannel`, for example `EXP` Expedia |
| `rooms` | per `RoomStay`: room type, every rate plan, arrival and departure, adults, children and infants, and the room total. Room type and rate plans are empty when SiteMinder has no mapping for them |
| `guest` | the primary guest: first and last name, email and the first phone number |
| `total` | `ResGlobalInfo/Total`, which SiteMinder calls the total for the whole reservation |

`SiteMinderReservationsReader` (in `createSiteMinderServices` as `reservations`) has three calls:

| Call | Sends | Notes |
| ---- | ----- | ----- |
| `readUndelivered()` | `OTA_ReadRQ` for the whole PMS (`RequestorID` = `SITEMINDER_PMS_CODE`, no `HotelCode`) | SiteMinder asks for one level only, and ARI already works per PMS. Returns what `readReservations` returns: the reservations and how many were skipped |
| `confirm(reservations)` | one `OTA_NotifReportRQ` with `<Success/>` | per reservation: status, message id, the Domits booking id as `ResID_Value` (`ResID_Type="14"`), and the time Domits saved it (`CreateDateTime` for `Book`, `LastModifyDateTime` for `Modify` and `Cancel`). Sends nothing when the list is empty |
| `reportFailure(reservation, error)` | one `OTA_NotifReportRQ` with `<Errors>` and that one reservation, without a booking id | the error type and code come from SiteMinder's error tables. The text is cut to 200 characters and must not contain guest data, because the hotel can see it |

Each call has its own `EchoToken`. A refused or failed call throws `SiteMinderSoapError`, like the ARI calls.

`readReservations` never reads `Guarantee` or `PaymentCard`, so card details do not end up in Domits even when a channel sends them. A reservation without a SiteMinder id or message id can be neither saved nor confirmed, so it is skipped and counted in `skipped`; the other reservations in the same answer are still read. A response with a `DOCTYPE` is refused.

## Saving reservations

`SiteMinderReservationSync.run()` does steps 1 to 4 above. `reservationSync` in `createSiteMinderServices` builds it. The Lambda handler runs it for the task `read-reservations`, behind the kill switch `SITEMINDER_RESERVATIONS_ENABLED`. How to schedule it is in `siteminder-reservations-schedule.md`.

Every room of a reservation becomes one Domits booking, because one SiteMinder room type is one Domits property (see Mapping). The bookings are written by the shared `ChannexExternalBookingImportRepository` with `SITEMINDER_BOOKING_PROFILE`: host name `SiteMinder`, booking type `siteminder`, guest id `SITEMINDER_GUEST:<room key>` and payment id `SITEMINDER:<room key>`.

| Thing | Value |
| ----- | ----- |
| Room key | `<siteMinderId>:<roomTypeCode>:<n>`, where `n` counts rooms of the same room type in the reservation. It does not depend on the room order, so a later change finds the same room |
| Domits booking id | `buildDeterministicBookingId("SITEMINDER", <account id>, <room key>)`, so saving the same room again never makes a second booking |
| Reservation link | one `channel_reservation_link` row per reservation (`externalReservationId` = `siteMinderId`) with the room keys in `rawPayload`. A change or cancel reads the rooms from here, so it still finds them after the host unlinked a room type |
| Booking id sent to SiteMinder | the booking of the first room. A cancel for a reservation Domits never saved is confirmed with the deterministic id of the reservation itself |
| Guest | first and last name of the primary guest, else `SiteMinder guest`. Email and phone are not saved |
| Guests | adults plus children of the room, or 1 when both are 0 |
| Price | the room total after tax, else before tax, only when it is in `SITEMINDER_CURRENCY`. Another currency saves no price rather than a wrong one |
| Source | the booking channel name, else its code, else `SiteMinder` |

| Status | What Domits does |
| ------ | ---------------- |
| `Book` | saves every room. A room that already exists (the same reservation delivered again) is updated, not saved twice |
| `Modify` | updates the rooms that exist, saves new rooms, and cancels rooms that are no longer in the reservation. A change for a reservation Domits never saved is saved as new |
| `Cancel` | cancels every room in the reservation link. A room that is already cancelled is left alone |

A change keeps a booking on the Domits property it was saved on, also when its room type was linked to another property since; the nights change on that same property. A room that an earlier change removed and a later change adds back is booked again.

Every save, change and cancel also writes a `SITEMINDER_IMPORT` row to the Channex ARI outbox in the same transaction: the new nights close and the old nights open again on Channex. `SITEMINDER_IMPORT` is urgent like `CHANNEX_IMPORT`, so it skips the quiet period. A property without a Channex mapping is skipped by the worker (`NOT_MAPPED`).

Everything is checked before anything is written. A reservation Domits can never save is reported to SiteMinder with a fixed text (no guest data), and nothing is saved:

| Problem | Type | Code | Text |
| ------- | ---- | ---- | ---- |
| The hotel is not linked to a Domits host through SiteMinder | 3 | 392 | Hotel is not linked to a Domits host |
| A room type is not linked, its link is turned off, or its Domits property no longer exists | 3 | 402 | Room type is not linked to a Domits property |
| No rooms, a room without a room type, or no valid stay (departure must be after arrival) | 3 | 321 | Reservation has no rooms or no valid stay dates |
| A `ResStatus` other than `Book`, `Modify` or `Cancel`, or none at all. Checked first, before anything is read or saved. The error report echoes the status SiteMinder sent, or leaves `ResStatus` out when it was empty | 3 | 321 | Reservation has no valid status |

Type 3 is the OTA type "Biz rule", and the codes come from SiteMinder's [error codes](https://developer.siteminder.com/pmsxchange-api/additional-resources/reference-tables/error-codes). Check them in the certification.

Any other error, for example the database, is not reported. The reservation stays unconfirmed and comes back on the next read. The run logs `SITEMINDER_RESERVATION_RETRY_LATER` with the message id, status and error code or name, and at the end `SITEMINDER_RESERVATIONS_RUN` with only counts: `read`, `skipped`, `saved`, `failed`, `retryLater`. It never logs the SiteMinder answer or guest data. When the confirmation itself does not reach SiteMinder, the run fails; the saved reservations come back and are saved again without a second booking.

Once a message of a reservation has to wait, the later messages of the same reservation in that run wait too (logged with reason `EARLIER_MESSAGE_PENDING`). Otherwise a `Cancel` could be saved before its `Book`, and the `Book` would come back on the next read and book the nights again. A message that was refused to SiteMinder does not hold the later ones, because SiteMinder will not deliver it again.

Not built yet:

- Turning on the schedule (every 3 minutes): done by hand with `siteminder-reservations-schedule.md`.
- Turning on step 5, sending the new availability after a reservation (every minute): done by hand with `siteminder-availability-schedule.md`.
- What to do when the nights are already taken in Domits (an overbooking). The booking is saved like a Channex import; how to warn the host is still a product decision.
- The frontend shows `bookingtype = siteminder` like any other booking. `isChannexBooking` only knows `channex`.

## When a send is tried again

`SiteMinderSoapError.retryable` says whether the same message can work on a later try:

| Answer | Retryable | Why |
| ------ | --------- | --- |
| Timeout or network error | yes | the message may not have reached SiteMinder |
| HTTP 5xx without an OTA answer | yes | SiteMinder had a problem, not the message |
| OTA `Errors` answer | no | SiteMinder refused the message itself |
| SOAP fault (for example wrong credentials), also with HTTP 500 | no | sending the same message again gives the same fault |

## Mapping

The mapping uses the shared `channel_integration_*` tables that Channex also uses, so there is no new table or migration.

| Table | SiteMinder value |
| ----- | ---------------- |
| `channel_integration_account` | one row per hotel, `channel = SITEMINDER`, `externalAccountId` = the SiteMinder hotel code, `userId` = the host it is assigned to, `credentialsRef` = the secret name |
| `channel_integration_property` | `externalPropertyId` = SiteMinder hotel code |
| `channel_integration_room_type` | `externalRoomTypeId` = `roomTypeCode` (also used as `InvTypeCode`) |
| `channel_integration_rate_plan` | `externalRatePlanId` = `ratePlanCode` |

One SiteMinder room type is one Domits property. In SiteMinder a host sells villas, apartments and holiday homes as room types inside one property (the API calls it a hotel), each with a number of units. In Domits one property is one rentable unit. So a villa park with two villas is one SiteMinder hotel with two room types, linked to two Domits properties, and a reservation for both villas becomes two Domits bookings. Decided with Stefan on 9 November 2026; refusing multi-room reservations is not an option, and SiteMinder tests them in its certification.

Availability for a linked room type must be sent as 1 or 0 per date, taken from the calendar of its Domits property, so SiteMinder never sells one villa twice, even when the room type says more units. `util/villaAvailability.js` does this with the same rules as the Channex payload.

### Assigning a hotel

Domits cannot check who owns a SiteMinder hotel, so a host never types a hotel code (`siteminder-connect-design.md`). Domits staff assign it once, with the Lambda task `assign-hotel` and `events/siteminder-assign-hotel.event.json`. `SiteMinderHotelAssignment.assign({ userId, hotelCode })`:

1. The user must have at least one Domits property (`SITEMINDER_HOST_NOT_FOUND`). SiteMinder is not called otherwise.
2. Reads Rooms and Rates for the hotel. A hotel without room rates for our PMS gives `SITEMINDER_HOTEL_HAS_NO_ROOM_RATES` and nothing is stored.
3. A new hotel gets an account row with status `CONNECTED` (`outcome: "ASSIGNED"`). Running it again for the same host changes nothing (`"ALREADY_ASSIGNED"`).
4. A hotel that is assigned to another host moves only while none of its villas is linked (`"MOVED"`, with `previousUserId`), so a wrong `userId` can be corrected. The move is one statement that only matches the host that was read. Once a villa is linked, the answer is `SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST` and nothing changes.

The task has no kill switch, because it sends nothing to SiteMinder. A refusal fails the run with its code, so the person running it sees why. Only an event with `task: "assign-hotel"` starts it; the host routes must never pass a task on.

### Linking a villa

`SiteMinderMappingService.syncRoomType({ userId, domitsPropertyId, hotelCode, roomTypeCode })`:

1. Only the owner of the Domits property may link it.
2. The hotel must be assigned to this host, with a `CONNECTED` account (`SITEMINDER_HOTEL_NOT_ASSIGNED`). A link never creates an account.
3. A villa has one SiteMinder link over all hotels of the host (`SITEMINDER_PROPERTY_ALREADY_MAPPED`). Otherwise the worker would find two room types and stop sending, while both keep selling. A link to another channel, such as Channex, is allowed.
4. A room type can be linked to only one Domits property at a time (`SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`), so one villa never gets two calendars.
5. A villa with an active room type in this hotel cannot switch to another one (`SITEMINDER_VILLA_ALREADY_LINKED`). SiteMinder keeps the last availability of the old room type, so it would keep selling it. Until there is an unlink flow, staff switch the old room type off first.
6. Reads Rooms and Rates from SiteMinder. A room type that SiteMinder does not have gives `SITEMINDER_ROOM_TYPE_NOT_FOUND` and nothing is stored.
7. Stores the hotel and the rate plans as `ACTIVE` for this Domits property, and sets rate plans SiteMinder no longer returns to `INACTIVE`.
8. Stores the room type as `ACTIVE` and, if it was not linked yet, queues a full sync of the villa (`fullSyncQueued` in the answer). A new link and its full sync are written in one transaction: when queueing fails, the room type is not stored either, so linking again queues it after all.

Checks 1 to 5 run before SiteMinder is called. They read and then write, so two links at the same second can both pass them. For two villas on one room, `syncRoomType` therefore looks at the room again after it wrote the link. When another villa is active on it, it switches its own link off and answers `SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`. When two requests do this at the same moment, both can switch themselves off, which fails safe. For one villa on two rooms or in two hotels, the worker stops sending for that villa with `SITEMINDER_ROOM_TYPE_AMBIGUOUS`, and staff fix the links.

Linking the same room again is safe and queues no second full sync. SiteMinder keeps the last availability of a room type that is no longer linked; close it in SiteMinder.

### Host routes

The connect screen uses two routes of this Lambda. The host comes only from the Cognito token; a user id in the query or the body is ignored. Without a user in the token the answer is 401 and nothing is read. A request can never start a task such as `assign-hotel`, because an event with an `httpMethod` only goes to these routes.

`GET /integrations/siteminder/hotels` gives the `CONNECTED` hotels of the host:

```json
{
  "hotels": [
    {
      "hotelCode": "PMSXTEST1",
      "rooms": [
        { "roomTypeCode": "DORM", "roomTypeName": "Dormitory Room", "domitsPropertyIds": ["<linked villa>"], "inSiteMinder": true },
        { "roomTypeCode": "FAM", "roomTypeName": "Family Room", "domitsPropertyIds": [], "inSiteMinder": true }
      ],
      "roomsError": null
    }
  ]
}
```

`domitsPropertyIds` lists every villa that is linked to the room, and is empty for a room that is free. It has more than one villa only when two links raced, so the screen can show it. A room that is linked but that SiteMinder no longer returns is listed with `inSiteMinder: false` and the name that was saved, so the host sees why a villa is refused. When SiteMinder fails for a hotel, that hotel has `roomsError: "SITEMINDER_UNAVAILABLE"` and only its linked rooms, with the name that was saved, and the other hotels still load. Those rooms keep `inSiteMinder: true`: it is `false` only when SiteMinder answered without the room. Free rooms are missing then, so no new link can be made for that hotel until SiteMinder answers. A hotel without room rates has no error and no rooms, except the ones that are still linked, with `inSiteMinder: false`.

`POST /integrations/siteminder/links` with `{ "hotelCode", "roomTypeCode", "domitsPropertyId" }` calls `syncRoomType` and answers what it answers. A refusal answers `{ "code", "message" }`:

| Status | Codes |
| ------ | ----- |
| 400 | `SITEMINDER_MAPPING_INVALID` |
| 401 | `UNAUTHORIZED` |
| 403 | `SITEMINDER_HOTEL_NOT_ASSIGNED`, `SITEMINDER_MAPPING_PROPERTY_NOT_OWNED` |
| 404 | `SITEMINDER_MAPPING_PROPERTY_NOT_FOUND`, `SITEMINDER_ROOM_TYPE_NOT_FOUND` |
| 409 | `SITEMINDER_PROPERTY_ALREADY_MAPPED`, `SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`, `SITEMINDER_VILLA_ALREADY_LINKED`, `SITEMINDER_HOTEL_HAS_NO_ROOM_RATES` |
| 502 | `SITEMINDER_UNAVAILABLE` |
| 500 | `SITEMINDER_REQUEST_FAILED`; the real error is only in the log |

The routes do not work yet. API Gateway needs both paths with the Cognito authorizer, CORS and a deployment, and the Lambda still has `.deployment-disabled`.

### Where the tables are

The `channel_integration_*` tables exist only in the `main` schema, not in `test` (see `docs/internal/tools/dsql_channel_property_claim_runbook.md`). On 15 December 2026 `main` had no SiteMinder accounts, so there are no old links to clean up. An `assign-hotel` run on the deployed Lambda writes to `main`.

The ARI check (`SiteMinderInventoryService`) accepts the room types of every Domits property of the host in that hotel.

## Why sending is checked first

Seen in the sandbox: SiteMinder answers `Success` for an unknown rate plan code and for a currency other than the hotel's, and then drops or applies the update without telling us. So `SiteMinderInventoryService` only sends when:

- the hotel is mapped to a Domits property through a `SITEMINDER` account,
- every room type (and for restrictions and rates, every room type + rate plan) is `ACTIVE` in that mapping,
- rates are in `SITEMINDER_CURRENCY` (Domits prices in one currency; SiteMinder does not convert).

Anything else is refused with a `SiteMinderMappingError` before a call is made.

Rates go out as `AmountBeforeTax`: the Domits base rate is the net nightly accommodation charge, before VAT and local taxes (confirmed by Stefan on 2026-10-28).

## Values checked before sending

- Dates are `yyyy-mm-dd` and must be a real calendar day (`isIsoDate` in `util/otaValues.js`), so 2026-02-30 is refused before it reaches SiteMinder.
- Amounts are sent with two decimals, rounded half up on the decimal value (`toAmount`): 1.005 becomes "1.01", where `(1.005).toFixed(2)` would give "1.00".

## Configuration

| Variable | Default | Meaning |
| -------- | ------- | ------- |
| `SITEMINDER_PMS_CODE` | required | Our PMS code (RequestorID) from SiteMinder. The sandbox uses `PMSXTEST` |
| `SITEMINDER_CURRENCY` | `EUR` | Currency of every rate |
| `SITEMINDER_BASE_URL` | pre-production | `https://tpi-pmsx.preprod.siteminderlabs.com` until go-live. Must start with `https://`, because the Basic and WS-Security credentials go with every request; anything else makes `createSiteMinderServices` throw before the secret is read |
| `SITEMINDER_SECRET_NAME` | `domits/siteminder/pmsxchange` | Secrets Manager secret (eu-north-1) with `{"username": "...", "password": "..."}` |
| `SITEMINDER_RESERVATIONS_ENABLED` | off | Only `true` lets the handler read and save reservations. Anything else skips the run without reading the secret |

One PMS-level login covers all hotels. It never goes into code, logs or errors.

## Testing against the sandbox

SiteMinder's shared test account (PMS code `PMSXTEST`, hotels `PMSXTEST1` to `PMSXTEST3`) is in their Postman workspace, environment "pmsXchange - Rooms and Rates TEST". Production access needs a SiteMinder partnership and their certification (create, modify, flush and reservation scenarios).
