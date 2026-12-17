import { LocationMapping } from "../../util/mapping/location.js";
import { PaginatedPropertyMapping } from "../../util/mapping/paginatedProperty.js";
import { NotFoundException } from "../../util/exception/NotFoundException.js";
import {
    applyListingCursor,
    joinLatestApproval,
    orderByListingPosition,
} from "./listingPosition.js";
import { geocodeAddress } from "../../util/geocoding.js";
import { toExactCoordinates } from "../../util/exactCoordinates.js";
import Database from "database";
import {Property_Location} from "database/models/Property_Location";
import {Property} from "database/models/Property";

const normalizeAddressPart = (value) => String(value ?? "").trim().toLowerCase();

// Compares the fields geocoding uses, plus the extension. Without a stored row there is nothing to keep.
const hasAddressChanged = (stored, location) =>
    !stored ||
    [
        [stored.street, location.street],
        [stored.housenumber, location.houseNumber],
        [stored.housenumberextension, location.houseNumberExtension],
        [stored.postalcode, location.postalCode],
        [stored.city, location.city],
        [stored.country, location.country],
    ].some(([before, after]) => normalizeAddressPart(before) !== normalizeAddressPart(after));

export class PropertyLocationRepository {

    constructor(systemManager) {
        this.systemManager = systemManager
    }

    async getPropertyLocationById(id, transactionManager = null) {
        const client = transactionManager || (await Database.getInstance());
        const result = await client
            .getRepository(Property_Location)
            .createQueryBuilder("property_location")
            .where("property_id = :id", { id: id })
            .getOne();
        return result ? LocationMapping.mapDatabaseEntryToLocation(result) : null;
    }

    async getFullPropertyLocationById(id) {
        const client = await Database.getInstance();
        const result = await client
            .getRepository(Property_Location)
            .createQueryBuilder("property_location")
            .where("property_id = :id", { id: id })
            .getOne();
        return result ? LocationMapping.mapDatabaseEntryToFullLocation(result) : null;
    }

    // The stored point without rounding, for the owner and co-host route only. The guest mappings in
    // LocationMapping round the point or leave it out, and must stay that way.
    async getExactCoordinatesById(id) {
        const client = await Database.getInstance();
        const result = await client
            .getRepository(Property_Location)
            .createQueryBuilder("property_location")
            .where("property_id = :id", { id: id })
            .getOne();
        return toExactCoordinates(result?.latitude, result?.longitude);
    }

    // `coordinates` is the answer of a geocode the caller already ran (null when it found nothing).
    // A transaction passes it in so no network call is made while the transaction is open.
    async create(location, transactionManager = null, { coordinates } = {}) {
        const client = transactionManager || (await Database.getInstance());
        // Derive coordinates from the address (best effort — null on failure).
        // External integrations such as PriceLabs require latitude/longitude.
        const coords = coordinates === undefined ? await geocodeAddress(location) : coordinates;
        await client
            .createQueryBuilder()
            .insert()
            .into(Property_Location)
            .values({
                property_id: location.property_id,
                city: location.city,
                country: location.country,
                housenumber: location.houseNumber,
                housenumberextension: location.houseNumberExtension,
                postalcode: location.postalCode,
                street: location.street,
                latitude: coords?.latitude ?? null,
                longitude: coords?.longitude ?? null
            })
            .execute();
        const result = await this.getPropertyLocationById(location.property_id, transactionManager);
        return result ? result : null;
    }

    async updatePropertyLocationById(propertyId, location) {
        const client = await Database.getInstance();
        const stored = await client
            .getRepository(Property_Location)
            .createQueryBuilder("property_location")
            .where("property_id = :propertyId", { propertyId })
            .getOne();
        // Address may have changed — re-derive coordinates (best effort).
        const coords = await geocodeAddress(location);
        const fields = {
            city: location.city,
            country: location.country,
            housenumber: location.houseNumber,
            housenumberextension: location.houseNumberExtension || "",
            postalcode: location.postalCode,
            street: location.street,
        };
        if (coords) {
            fields.latitude = coords.latitude;
            fields.longitude = coords.longitude;
        } else if (hasAddressChanged(stored, location)) {
            // The point is public (rounded), so an old point must not stay next to a new address.
            fields.latitude = null;
            fields.longitude = null;
        }
        await client
            .createQueryBuilder()
            .update(Property_Location)
            .set(fields)
            .where("property_id = :propertyId", { propertyId })
            .execute();

        return await this.getFullPropertyLocationById(propertyId);
    }

    async getActivePropertiesByCountry(country, lastEvaluatedKey) {
        const client = await Database.getInstance();
        let query = client
            .getRepository(Property)
            .createQueryBuilder("property")
            .select(["property.id", "property.createdat"])
            .innerJoin("property_location", "pl", "pl.property_id = property.id")
            .where("pl.country = :country", { country: country })
            .andWhere("property.status = :status", { status: "ACTIVE" });
        query = orderByListingPosition(joinLatestApproval(query)).limit(12);

        // The cursor lookup is limited to this country: a cursor from another country is a 400, not a skipped page.
        const inThisCountry = (lookup) =>
            lookup
                .innerJoin("property_location", "pl", "pl.property_id = property.id")
                .andWhere("pl.country = :country", { country: country });
        query = await applyListingCursor(client, query, lastEvaluatedKey, inThisCountry);

        const result = await query.getMany();

        if (result.length < 1) {
            throw new NotFoundException(`No property found.`)
        }

        return PaginatedPropertyMapping.mapDatabaseEntriesToPaginatedIdentifiers(result);
    }

}