import Database from "database";
import { randomUUID } from "node:crypto";
import { STATIC_PAGE_ATTEMPT_LIMIT } from "./staticPageOutboxRepository.js";
import { WebsitePublishConflictError } from "../../util/exception/WebsitePublishConflictError.js";
import { WebsitePublishNotAllowedError } from "../../util/exception/WebsitePublishNotAllowedError.js";
import { WebsiteSitePropertyNotAllowedError } from "../../util/exception/WebsiteSitePropertyNotAllowedError.js";
import { retryWebsiteDelete } from "./websiteDeleteRetry.js";
import {
  encodeSitePropertySnapshots,
  readStoredSitePropertySnapshots,
} from "../../util/sitePropertySnapshotsColumn.js";

const SITE_ALLOWED_STATUSES = new Set(["DRAFT", "PREVIEW", "PUBLISHED", "SUSPENDED"]);
const PUBLISH_ATTEMPT_LIMIT = 3;
const SERIALIZATION_FAILURE_SQLSTATE = "40001";
const DEFAULT_SITE_LOCALE = "en";
const EMPTY_JSON_OBJECT = "{}";
const SITE_SELECT_COLUMNS = `id,
        property_id,
        host_id,
        site_name,
        primary_locale,
        status,
        template_key,
        published_property_snapshot_json,
        published_content_overrides_json,
        published_theme_overrides_json,
        preview_token_hash,
        published_at,
        suspended_at,
        static_page_revision,
        created_at,
        updated_at`;

const resolveSchemaName = (client) => {
  if (process.env.TEST === "true") {
    return "test";
  }

  const configuredSchema = client?.options?.schema;
  if (typeof configuredSchema === "string" && configuredSchema.trim()) {
    return configuredSchema.trim();
  }

  return "main";
};

const siteTableName = (schemaName) => `${schemaName}.standalone_site`;

const propertyTableName = (schemaName) => `${schemaName}.property`;

const staticPageOutboxTableName = (schemaName) => `${schemaName}.static_page_outbox`;

const siteDomainTableName = (schemaName) => `${schemaName}.standalone_site_domain`;

const OUTBOX_UPSERT_CLAUSE = `ON CONFLICT (site_id)
      DO UPDATE SET
        property_id = EXCLUDED.property_id,
        host_id = EXCLUDED.host_id,
        revision = EXCLUDED.revision,
        status = CASE WHEN static_page_outbox.status = 'BUILDING' THEN 'BUILDING' ELSE 'PENDING' END,
        attempt_count = 0,
        failure_reason = NULL,
        updated_at = CASE WHEN static_page_outbox.status = 'BUILDING' THEN static_page_outbox.updated_at ELSE EXCLUDED.updated_at END,
        processed_at = NULL`;

const OUTBOX_INSERT_COLUMNS = `(
        site_id,
        property_id,
        host_id,
        revision,
        status,
        attempt_count,
        failure_reason,
        created_at,
        updated_at,
        processed_at
      )`;

const queueStaticPage = (queryRunner, outboxTableName, site, now) =>
  queryRunner.query(
    `INSERT INTO ${outboxTableName} ${OUTBOX_INSERT_COLUMNS}
      VALUES ($1, $2, $3, $4, 'PENDING', 0, NULL, $5, $5, NULL)
      ${OUTBOX_UPSERT_CLAUSE}`,
    [site.id, site.propertyId, site.hostId, site.staticPageRevision, now],
    true
  );

const queueStaticPages = (queryRunner, outboxTableName, siteTableName, siteIds, now) =>
  queryRunner.query(
    `INSERT INTO ${outboxTableName} ${OUTBOX_INSERT_COLUMNS}
      SELECT id, property_id, host_id, static_page_revision, 'PENDING', 0, NULL, $2, $2, NULL
      FROM ${siteTableName}
      WHERE id = ANY($1)
      ${OUTBOX_UPSERT_CLAUSE}`,
    [siteIds, now],
    true
  );

const runStatement = async (client, statement, parameters) => {
  const queryRunner = client.createQueryRunner();
  try {
    const result = await queryRunner.query(statement, parameters, true);
    return {
      records: Array.isArray(result?.records) ? result.records : [],
      affected: Number(result?.affected) || 0,
    };
  } finally {
    await queryRunner.release();
  }
};
const buildSiteSelectQuery = (tableName, whereClause) =>
  `SELECT
        ${SITE_SELECT_COLUMNS}
      FROM ${tableName}
      ${whereClause}
      LIMIT 1`;

const safeParseJson = (rawValue, fallbackValue = {}) => {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return fallbackValue;
  }

  try {
    return JSON.parse(rawValue);
  } catch {
    return fallbackValue;
  }
};

const normalizeJsonObject = (value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return JSON.stringify(value);
  }

  if (typeof value === "string") {
    try {
      const parsedValue = JSON.parse(value);
      if (parsedValue && typeof parsedValue === "object" && !Array.isArray(parsedValue)) {
        return JSON.stringify(parsedValue);
      }
    } catch {
      return EMPTY_JSON_OBJECT;
    }
  }

  return EMPTY_JSON_OBJECT;
};

const normalizeSiteStatus = (status) => {
  const normalizedStatus = String(status || "DRAFT").trim().toUpperCase();
  if (!SITE_ALLOWED_STATUSES.has(normalizedStatus)) {
    throw new TypeError("website site status must be DRAFT, PREVIEW, PUBLISHED, or SUSPENDED.");
  }

  return normalizedStatus;
};

const normalizeLocale = (locale) => {
  const normalizedLocale = String(locale || "").trim().toLowerCase();
  return normalizedLocale || DEFAULT_SITE_LOCALE;
};

const toStaticPageRevision = (value) => {
  if (value === null || value === undefined) {
    return 0;
  }

  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision > 0 ? revision : 0;
};

const mapSiteRow = (row) => {
  if (!row) {
    return null;
  }

  return {
    id: String(row.id),
    propertyId: String(row.property_id),
    hostId: String(row.host_id),
    siteName: String(row.site_name),
    primaryLocale: String(row.primary_locale),
    status: String(row.status),
    templateKey: String(row.template_key),
    publishedPropertySnapshot: safeParseJson(row.published_property_snapshot_json, {}),
    publishedContentOverrides: safeParseJson(row.published_content_overrides_json, {}),
    publishedThemeOverrides: safeParseJson(row.published_theme_overrides_json, {}),
    previewTokenHash: row.preview_token_hash ? String(row.preview_token_hash) : "",
    publishedAt: row.published_at === null || row.published_at === undefined ? null : Number(row.published_at),
    suspendedAt: row.suspended_at === null || row.suspended_at === undefined ? null : Number(row.suspended_at),
    staticPageRevision: toStaticPageRevision(row.static_page_revision),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
};

export class DirectBookingWebsiteSiteRepository {
  constructor(systemManager) {
    this.systemManager = systemManager;
  }

  async deleteSiteByPropertyIdAndHostId(propertyId, hostId) {
    return retryWebsiteDelete(() => this.deleteSiteByPropertyIdAndHostIdOnce(propertyId, hostId));
  }

  async deleteSiteByPropertyIdAndHostIdOnce(propertyId, hostId) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const outboxTableName = staticPageOutboxTableName(schemaName);
    const domainTableName = siteDomainTableName(schemaName);

    return client.transaction(async (manager) => {
      const siteResult = await manager.queryRunner.query(
        `DELETE FROM ${tableName}
      WHERE property_id = $1 AND host_id = $2
      RETURNING
        ${SITE_SELECT_COLUMNS}`,
        [propertyId, hostId],
        true
      );

      const site = mapSiteRow(siteResult?.records?.[0] || null);
      if (!site) {
        return null;
      }

      await manager.queryRunner.query(
        `DELETE FROM ${outboxTableName}
      WHERE site_id = $1`,
        [site.id],
        true
      );

      await manager.queryRunner.query(
        `DELETE FROM ${domainTableName}
      WHERE site_id = $1`,
        [site.id],
        true
      );

      return site;
    });
  }

  async upsertSiteWithStaticPageOutbox(input) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.upsertSiteWithStaticPageOutboxOnce(input);
      } catch (error) {
        const isConflict = String(error?.code || error?.driverError?.code || "") === SERIALIZATION_FAILURE_SQLSTATE;
        if (!isConflict) throw error;
        if (attempt >= PUBLISH_ATTEMPT_LIMIT) throw new WebsitePublishConflictError({ cause: error });
      }
    }
  }

  async upsertSiteWithStaticPageOutboxOnce({
    propertyId,
    hostId,
    siteName,
    primaryLocale = DEFAULT_SITE_LOCALE,
    status = "DRAFT",
    templateKey,
    publishedPropertySnapshot = {},
    publishedContentOverrides = {},
    publishedThemeOverrides = {},
    previewTokenHash = null,
    publishedAt = null,
    suspendedAt = null,
    sitePropertySnapshots = undefined,
  }) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const outboxTableName = staticPageOutboxTableName(schemaName);
    const now = Date.now();

    return client.transaction(async (manager) => {
      const activePropertyResult = await manager.queryRunner.query(
        `UPDATE ${propertyTableName(schemaName)}
      SET updatedat = $2
      WHERE id = $1 AND status = 'ACTIVE'
      RETURNING id`,
        [propertyId, now],
        true
      );
      if (!activePropertyResult?.records?.length) {
        throw new WebsitePublishNotAllowedError();
      }

      for (const { propertyId: sitePropertyId } of sitePropertySnapshots ?? []) {
        const sitePropertyResult = await manager.queryRunner.query(
          `SELECT id
      FROM ${propertyTableName(schemaName)}
      WHERE id = $1 AND hostid = $2 AND status = 'ACTIVE'
      FOR UPDATE`,
          [sitePropertyId, hostId],
          true
        );
        if (!sitePropertyResult?.records?.length) {
          throw new WebsiteSitePropertyNotAllowedError();
        }
      }

      const siteResult = await manager.queryRunner.query(
        `INSERT INTO ${tableName} (
        id,
        property_id,
        host_id,
        site_name,
        primary_locale,
        status,
        template_key,
        published_property_snapshot_json,
        published_content_overrides_json,
        published_theme_overrides_json,
        preview_token_hash,
        published_at,
        suspended_at,
        static_page_revision,
        created_at,
        updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 1, $14, $15)
      ON CONFLICT (property_id)
      DO UPDATE SET
        host_id = EXCLUDED.host_id,
        site_name = EXCLUDED.site_name,
        primary_locale = EXCLUDED.primary_locale,
        status = EXCLUDED.status,
        template_key = EXCLUDED.template_key,
        published_property_snapshot_json = EXCLUDED.published_property_snapshot_json,
        published_content_overrides_json = EXCLUDED.published_content_overrides_json,
        published_theme_overrides_json = EXCLUDED.published_theme_overrides_json,
        preview_token_hash = EXCLUDED.preview_token_hash,
        published_at = EXCLUDED.published_at,
        suspended_at = EXCLUDED.suspended_at,
        static_page_revision = COALESCE(standalone_site.static_page_revision, 0) + 1,
        updated_at = EXCLUDED.updated_at
      RETURNING
        ${SITE_SELECT_COLUMNS}`,
        [
          randomUUID(),
          propertyId,
          hostId,
          String(siteName || "").trim() || `website-${String(propertyId || "").slice(0, 8)}`,
          normalizeLocale(primaryLocale),
          normalizeSiteStatus(status),
          String(templateKey || "").trim(),
          normalizeJsonObject(publishedPropertySnapshot),
          normalizeJsonObject(publishedContentOverrides),
          normalizeJsonObject(publishedThemeOverrides),
          previewTokenHash ? String(previewTokenHash).trim() : null,
          publishedAt === null || publishedAt === undefined ? null : Number(publishedAt),
          suspendedAt === null || suspendedAt === undefined ? null : Number(suspendedAt),
          now,
          now,
        ],
        true
      );

      const site = mapSiteRow(siteResult?.records?.[0] || null);
      if (!site) {
        throw new Error("Publishing a website site did not return the stored site.");
      }

      if (sitePropertySnapshots !== undefined) {
        await manager.queryRunner.query(
          `UPDATE ${tableName}
      SET published_site_properties_json = $2
      WHERE id = $1`,
          [site.id, encodeSitePropertySnapshots(sitePropertySnapshots)],
          true
        );
      }

      await queueStaticPage(manager.queryRunner, outboxTableName, site, now);

      return site;
    });
  }

  async updateSiteStatusWithStaticPageOutbox(siteId, status) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const outboxTableName = staticPageOutboxTableName(schemaName);
    const normalizedStatus = normalizeSiteStatus(status);
    const now = Date.now();
    const suspendedAt = normalizedStatus === "SUSPENDED" ? now : null;

    return client.transaction(async (manager) => {
      const siteResult = await manager.queryRunner.query(
        `UPDATE ${tableName}
      SET
        status = $2,
        suspended_at = $3,
        static_page_revision = COALESCE(static_page_revision, 0) + 1,
        updated_at = $4
      WHERE id = $1
      RETURNING
        ${SITE_SELECT_COLUMNS}`,
        [siteId, normalizedStatus, suspendedAt, now],
        true
      );

      const site = mapSiteRow(siteResult?.records?.[0] || null);
      if (!site) {
        return null;
      }

      await queueStaticPage(manager.queryRunner, outboxTableName, site, now);

      return site;
    });
  }

  async queueStaticPage(siteId, { attemptLimit = STATIC_PAGE_ATTEMPT_LIMIT, evenWhileBusy = false } = {}) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const outboxTableName = staticPageOutboxTableName(schemaName);
    const now = Date.now();

    return client.transaction(async (manager) => {
      const siteResult = await manager.queryRunner.query(
        `UPDATE ${tableName}
      SET
        static_page_revision = COALESCE(static_page_revision, 0) + 1,
        updated_at = $2
      WHERE id = $1
        AND status = 'PUBLISHED'
        AND ($4 OR NOT EXISTS (
          SELECT 1
          FROM ${outboxTableName} AS outbox
          WHERE outbox.site_id = $1
            AND (outbox.status IN ('PENDING', 'BUILDING')
              OR (outbox.status = 'FAILED' AND outbox.attempt_count < $3))
        ))
      RETURNING
        ${SITE_SELECT_COLUMNS}`,
        [siteId, now, attemptLimit, Boolean(evenWhileBusy)],
        true
      );

      const site = mapSiteRow(siteResult?.records?.[0] || null);
      if (!site) {
        return false;
      }

      await queueStaticPage(manager.queryRunner, outboxTableName, site, now);

      return true;
    });
  }

  async queueStaticPagesForPublishedSites({ batchSize = 25, maxBatches = 200 } = {}) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const outboxTableName = staticPageOutboxTableName(schemaName);
    const normalizedBatchSize =
      Number.isSafeInteger(Number(batchSize)) && Number(batchSize) > 0 ? Math.min(Number(batchSize), 25) : 25;
    const siteIds = [];
    let cursor = "";

    for (let batch = 0; batch < maxBatches; batch += 1) {
      const now = Date.now();
      const queued = await client.transaction(async (manager) => {
        const siteResult = await manager.queryRunner.query(
          `UPDATE ${tableName}
      SET
        static_page_revision = COALESCE(static_page_revision, 0) + 1,
        updated_at = $3
      WHERE id IN (
        SELECT id
        FROM ${tableName}
        WHERE status = 'PUBLISHED'
          AND id > $1
        ORDER BY id ASC
        LIMIT $2
      )
      RETURNING id`,
          [cursor, normalizedBatchSize, now],
          true
        );

        const ids = (siteResult?.records || []).map((record) => String(record.id)).sort();
        if (ids.length > 0) {
          await queueStaticPages(manager.queryRunner, outboxTableName, tableName, ids, now);
        }

        return ids;
      });

      siteIds.push(...queued);
      if (queued.length < normalizedBatchSize) {
        return { siteIds, complete: true };
      }
      cursor = queued.at(-1);
    }

    const remaining = await client.query(
      `SELECT id
      FROM ${tableName}
      WHERE status = 'PUBLISHED'
        AND id > $1
      LIMIT 1`,
      [cursor]
    );

    return { siteIds, complete: !(Array.isArray(remaining) && remaining.length > 0) };
  }

  async getSiteByPropertyIdAndHostId(propertyId, hostId) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);

    const rows = await client.query(buildSiteSelectQuery(tableName, "WHERE property_id = $1 AND host_id = $2"), [
      propertyId,
      hostId,
    ]);

    return mapSiteRow(rows?.[0] || null);
  }

  async getSiteByPropertyId(propertyId) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);

    const rows = await client.query(buildSiteSelectQuery(tableName, "WHERE property_id = $1"), [propertyId]);

    return mapSiteRow(rows?.[0] || null);
  }

  async getSiteById(siteId) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);

    const rows = await client.query(buildSiteSelectQuery(tableName, "WHERE id = $1"), [siteId]);

    return mapSiteRow(rows?.[0] || null);
  }

  async getPublishedSitePropertySnapshots(siteId, staticPageRevision) {
    const client = await Database.getInstance();
    const tableName = siteTableName(resolveSchemaName(client));

    const rows = await client.query(
      `SELECT published_site_properties_json FROM ${tableName} WHERE id = $1 AND static_page_revision = $2`,
      [siteId, staticPageRevision]
    );
    const snapshots = readStoredSitePropertySnapshots(safeParseJson(rows?.[0]?.published_site_properties_json, []));

    return Array.isArray(snapshots) ? snapshots : [];
  }

  async getSitePropertyStates(propertyIds) {
    if (propertyIds.length === 0) {
      return [];
    }

    const client = await Database.getInstance();
    const rows = await client.query(
      `SELECT id, hostid, status FROM ${propertyTableName(resolveSchemaName(client))} WHERE id = ANY($1)`,
      [propertyIds]
    );

    return (rows || []).map((row) => ({ id: String(row.id), hostId: String(row.hostid), status: String(row.status) }));
  }

  async getPublishedSiteByNormalizedIdPrefix(normalizedIdPrefix) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const normalizedPrefix = String(normalizedIdPrefix || "")
      .trim()
      .toLowerCase();
    if (!normalizedPrefix) {
      return null;
    }

    const rows = await client.query(
      `SELECT
        ${SITE_SELECT_COLUMNS}
      FROM ${tableName}
      WHERE status = 'PUBLISHED'
        AND REPLACE(LOWER(id), '-', '') LIKE $1
      ORDER BY published_at DESC NULLS LAST, updated_at DESC
      LIMIT 1`,
      [`${normalizedPrefix}%`]
    );

    return mapSiteRow(rows?.[0] || null);
  }

  async updateSiteStatus(siteId, status) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const tableName = siteTableName(schemaName);
    const normalizedStatus = normalizeSiteStatus(status);
    const now = Date.now();
    const suspendedAt = normalizedStatus === "SUSPENDED" ? now : null;

    const { records } = await runStatement(
      client,
      `UPDATE ${tableName}
      SET
        status = $2,
        suspended_at = $3,
        updated_at = $4
      WHERE id = $1
      RETURNING
        ${SITE_SELECT_COLUMNS}`,
      [siteId, normalizedStatus, suspendedAt, now]
    );

    return mapSiteRow(records[0] || null);
  }

  async listPublishedSitesOfInactiveProperties({ limit } = {}) {
    const client = await Database.getInstance();
    const schemaName = resolveSchemaName(client);
    const normalizedLimit = Number(limit);
    if (!Number.isSafeInteger(normalizedLimit) || normalizedLimit <= 0) {
      throw new TypeError("limit must be a positive integer.");
    }

    const rows = await client.query(
      `SELECT
        s.id,
        s.property_id,
        s.host_id,
        p.status AS property_status
      FROM ${siteTableName(schemaName)} s
      LEFT JOIN ${schemaName}.property p ON p.id = s.property_id
      WHERE s.status = 'PUBLISHED'
        AND (p.id IS NULL OR p.status IS DISTINCT FROM 'ACTIVE')
      ORDER BY s.id ASC
      LIMIT $1`,
      [normalizedLimit + 1]
    );

    const candidates = (rows || []).map((row) => ({
      id: String(row.id),
      propertyId: String(row.property_id),
      hostId: String(row.host_id),
      propertyStatus: row.property_status ? String(row.property_status) : null,
    }));

    return { sites: candidates.slice(0, normalizedLimit), truncated: candidates.length > normalizedLimit };
  }
}
