import Database from "database";
import { createHash } from "node:crypto";
import { In, IsNull, LessThanOrEqual } from "typeorm";
import { Review_Alert_Work } from "database/models/Review_Alert_Work";
import { Review } from "database/models/Review";
import { Review_Response } from "database/models/Review_Response";
import { Property } from "database/models/Property";
import { HostReviewRepository } from "./hostReviewRepository.js";

export const enqueueReviewAlertWork = (manager, id, payload, due_at) => manager.getRepository(Review_Alert_Work)
  .createQueryBuilder().insert().values({ id, payload: JSON.stringify(payload), due_at, version: 0 })
  .onConflict('("id") DO NOTHING').execute();

export class ReviewAlertWorkRepository {
  async store() { return (await Database.getInstance()).getRepository(Review_Alert_Work); }
  async seed(end) { return enqueueReviewAlertWork(await Database.getInstance(), `trend:${end}`, { end, afterHost: "" }, end); }
  async due(now) { return (await this.store()).find({ where: { due_at: LessThanOrEqual(now) }, order: { due_at: "ASC", id: "ASC" }, take: 25 }); }
  async advance(job, payload, due_at, retries = []) {
    const update = store => store.update({ id: job.id, version: job.version },
      { payload: JSON.stringify(payload), due_at, version: job.version + 1 });
    if (!retries.length) return update(await this.store());
    const database = await Database.getInstance();
    return database.transaction(async manager => {
      const result = await update(manager.getRepository(Review_Alert_Work));
      if (result.affected === 0) return result;
      for (const { payload: retry, dueAt } of retries) {
        const key = createHash("sha256").update(JSON.stringify([retry.end, retry.host, retry.propertyId])).digest("hex");
        await enqueueReviewAlertWork(manager, `trend-retry:${key}`, retry, dueAt);
      }
      return result;
    });
  }
  async prune(day) {
    const store = await this.store();
    const rows = await store.createQueryBuilder("work").select("work.id")
      .where("work.due_at IS NULL")
      .andWhere("(work.id NOT LIKE 'trend:%' OR work.id < :currentScan)", { currentScan: `trend:${day}` })
      .orderBy("work.id", "ASC").take(100).getMany();
    if (rows.length) await store.delete({ id: In(rows.map(row => row.id)), due_at: IsNull() });
  }
  async context(id, now) {
    const database = await Database.getInstance();
    const review = await database.getRepository(Review).findOne({ where: { id },
      select: ["id", "property_id", "host_id", "review_type", "overall_rating", "status", "publication_status"] });
    const responses = await database.getRepository(Review_Response).find({ where: {
      reviewId: id, authorRole: "host", status: "published", deletedAt: IsNull(), publishedAt: LessThanOrEqual(now),
    }, select: ["reviewId", "authorRole", "status", "deletedAt", "publishedAt"], take: 1 });
    return { review, responses };
  }
  async nextHost(afterHost) {
    const database = await Database.getInstance();
    return (await database.getRepository(Property).createQueryBuilder("p").select("p.hostid", "id")
      .where("p.hostid > :afterHost", { afterHost }).groupBy("p.hostid").orderBy("p.hostid", "ASC").limit(1).getRawOne())?.id;
  }
  trend(host, options) { return new HostReviewRepository().getPropertyRatingTrendPage(host, options); }
}
