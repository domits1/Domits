import NotFoundException from "../util/exception/NotFoundException.js";
import Database from "database";
import { Property } from "database/models/Property";
import { Property_Pricing } from "database/models/Property_Pricing";
import { Property_Location } from "database/models/Property_Location";

const byPropertyId = (rows) => new Map(rows.map((row) => [row.property_id, row]));

class LambdaRepository {
  async getPropertiesFromHostId(hostId) {
    const client = await Database.getInstance();
    const properties = await client
      .getRepository(Property)
      .createQueryBuilder("property")
      .select(["property.id", "property.title"])
      .where("property.hostid = :hostId", { hostId })
      .getMany();

    if (properties.length < 1) {
      return [];
    }

    const propertyIds = properties.map((property) => property.id);
    const [pricingRows, locationRows, ruleRows] = await Promise.all([
      client
        .getRepository(Property_Pricing)
        .createQueryBuilder("property_pricing")
        .select(["property_pricing.property_id", "property_pricing.roomrate"])
        .where("property_pricing.property_id IN (:...propertyIds)", { propertyIds })
        .getMany(),
      client
        .getRepository(Property_Location)
        .createQueryBuilder("property_location")
        .select(["property_location.property_id", "property_location.city", "property_location.country"])
        .where("property_location.property_id IN (:...propertyIds)", { propertyIds })
        .getMany(),
      client
        .createQueryBuilder()
        .select("pr.property_id", "property_id")
        .addSelect("pr.rule", "rule")
        .addSelect("pr.value", "value")
        .from("property_rule", "pr")
        .where("pr.property_id IN (:...propertyIds)", { propertyIds })
        .getRawMany(),
    ]);

    const pricingByProperty = byPropertyId(pricingRows);
    const locationByProperty = byPropertyId(locationRows);
    const rulesByPropertyId = ruleRows.reduce((acc, r) => {
      acc[r.property_id] = acc[r.property_id] || [];
      acc[r.property_id].push({ rule: r.rule, value: r.value === true || r.value === "true" });
      return acc;
    }, {});

    return properties.map((property) => ({
      id: property.id,
      title: property.title,
      rate: pricingByProperty.get(property.id)?.roomrate ?? null,
      city: locationByProperty.get(property.id)?.city ?? null,
      country: locationByProperty.get(property.id)?.country ?? null,
      rules: rulesByPropertyId[property.id] || [],
    }));
  }

  async getPropertyPricingById(id) {
    const client = await Database.getInstance();
    const result = await client
      .getRepository(Property_Pricing)
      .createQueryBuilder("property_pricing")
      .where("property_pricing.property_id = :property_id", { property_id: id })
      .getMany();

    if (result.length === 0) {
      throw new NotFoundException("Unable to fetch property pricing data from the property_pricing table");
    }

    return {
      pricing: result,
    };
  }
}
export default LambdaRepository;
