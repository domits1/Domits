import Database from "database";
import { Property_Location } from "database/models/Property_Location";
import { Property_Check_In } from "database/models/Property_Check_In";
import { Property_Image } from "database/models/Property_Image";
import { Property_Image_Variant } from "database/models/Property_Image_Variant";
import { qualifyTableName } from "./propertyRepository.js";

const SITE_PROPERTIES_KEY = "siteProperties";
const PROPERTY_IMAGE_BASE_URL = "https://accommodation.s3.eu-north-1.amazonaws.com";

const sitePropertiesOf = (json) => {
  try {
    const entries = JSON.parse(json || "{}")?.[SITE_PROPERTIES_KEY];
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
};

const photoUrlOf = (key) =>
  key ? `${PROPERTY_IMAGE_BASE_URL}/${String(key).split("/").map(encodeURIComponent).join("/")}` : null;

const servedSiteUrl = (domains) => {
  const rows = Array.isArray(domains) ? domains : [];
  const served = rows.find((row) => row.status === "ACTIVE") ?? rows.find((row) => row.domain_type === "FALLBACK");
  return served?.domain ? `https://${served.domain}` : null;
};

const propertyUrlOf = (siteUrl, siteProperties, propertyId) => {
  if (!siteUrl) {
    return null;
  }
  const entry = siteProperties.length > 1 ? siteProperties.find((item) => item?.propertyId === propertyId) : null;
  return entry?.slug ? `${siteUrl}/properties/${encodeURIComponent(entry.slug)}` : siteUrl;
};

class GuestEmailDetailsRepository {
  async getDetails({ siteId, propertyId }) {
    const client = await Database.getInstance();
    const results = await Promise.allSettled([
      client.query(
        `SELECT site_name, published_content_overrides_json FROM ${qualifyTableName(client, "standalone_site")}
         WHERE id = $1 LIMIT 1`,
        [siteId]
      ),
      client.query(
        `SELECT domain, status, domain_type FROM ${qualifyTableName(client, "standalone_site_domain")}
         WHERE site_id = $1 AND status IN ('ACTIVE', 'PENDING')
         ORDER BY is_primary DESC, created_at ASC`,
        [siteId]
      ),
      client
        .getRepository(Property_Location)
        .findOne({ where: { property_id: propertyId }, select: ["city", "country"] }),
      client
        .getRepository(Property_Check_In)
        .findOne({ where: { property_id: propertyId }, select: ["checkInFrom", "checkOutFrom"] }),
      client
        .getRepository(Property_Image)
        .createQueryBuilder("image")
        .innerJoin(Property_Image_Variant, "variant", "variant.image_id = image.id AND variant.variant = :variant", {
          variant: "web",
        })
        .select("variant.s3_key", "s3_key")
        .where("image.property_id = :propertyId", { propertyId })
        .andWhere("image.status = :status", { status: "READY" })
        .andWhere("TRIM(variant.s3_key) <> ''")
        .orderBy("image.sort_order", "ASC")
        .addOrderBy("image.id", "ASC")
        .limit(1)
        .getRawOne(),
    ]);
    const [sites, domains, location, checkIn, image] = results.map((result) => result.value ?? null);
    const reasons = results.filter((result) => result.status === "rejected").map((result) => result.reason?.message);
    if (reasons.length > 0) {
      console.error("Some details for a website guest email could not be read.", { siteId, reasons });
    }
    const site = Array.isArray(sites) ? sites[0] : null;
    return {
      siteName: site?.site_name || null,
      city: location?.city || null,
      country: location?.country || null,
      checkInFrom: checkIn?.checkInFrom || null,
      checkOutFrom: checkIn?.checkOutFrom || null,
      photoUrl: photoUrlOf(image?.s3_key),
      propertyUrl: propertyUrlOf(
        servedSiteUrl(domains),
        sitePropertiesOf(site?.published_content_overrides_json),
        propertyId
      ),
    };
  }
}

export default GuestEmailDetailsRepository;
