import { ReviewAlertRules, responseOverdueHours } from "../model/reviewAlertRules.js";
import { readTrendPolicy } from "../model/ratingTrends.js";
import { ReviewAlertWorkRepository } from "../../data/reviewAlertWorkRepository.js";
import { ReviewAlertNotificationService } from "./reviewAlertNotificationService.js";
const DAY = 86400000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];
const SCAN_PAGES_PER_TICK = 5;

export class ReviewAlertProcessingService {
  constructor({ repository = new ReviewAlertWorkRepository(), delivery = new ReviewAlertNotificationService(), now = Date.now } = {}) {
    Object.assign(this, { repository, delivery, now });
  }
  async run(context) {
    const day = Math.floor(this.now() / DAY) * DAY;
    await this.repository.seed(day);
    await this.repository.prune(day);
    const jobs = await this.repository.due(this.now());
    for (const job of jobs) {
      try {
        let next = await this.process(job);
        for (let page = 1; next && page < SCAN_PAGES_PER_TICK
          && (context?.getRemainingTimeInMillis?.() ?? Infinity) > 5000; page++) {
          next = await this.process(next);
        }
      }
      catch { this.log({ workId: job.id }); }
    }
    return { processed: jobs.length };
  }
  log(details = {}, event = "REVIEW_ALERT_PROCESSING_FAILED") {
    console.error(JSON.stringify({ event, ...details, requiresReconciliation: true }));
  }
  async send(event, isEligible, retryMissingEmail = false) {
    const results = await this.delivery.deliver(event, { isEligible });
    return !results.some(({ status }) => status === "FAILED" || (retryMissingEmail && status === "EMAIL_UNAVAILABLE"));
  }
  async process(job) {
    let payload;
    try {
      payload = JSON.parse(job.payload);
      const now = this.now();
      if (payload.propertyId) {
        const options = { ...this.trendOptions(payload), propertyId: payload.propertyId };
        const [trend] = await this.repository.trend(payload.host, options);
        await this.deliverTrend(payload.host, options, trend);
        await this.repository.advance(job, payload, null);
        return;
      }
      if (!payload.reviewId) return await this.scan(job, payload, now);
      const hours = responseOverdueHours(process.env.REVIEW_RESPONSE_OVERDUE_HOURS);
      const input = { ...await this.repository.context(payload.reviewId, now), publishedAt: payload.publishedAt, now, overdueHours: hours };
      const rules = payload.phase === "publication" ? ["newReview", "lowRating"] : ["responseOverdue"];
      let delivered = true;
      for (const rule of rules) {
        const event = ReviewAlertRules[rule](input);
        if (!event) continue;
        const complete = await this.send({ ...event, overallRating: input.review.overall_rating }, async () => {
          const fresh = { ...input, ...await this.repository.context(payload.reviewId, this.now()), now: this.now() };
          return ReviewAlertRules[rule](fresh)?.eventKey === event.eventKey;
        }, true);
        delivered = delivered && complete;
      }
      if (!delivered) throw new Error("Alert delivery incomplete.");
      const deadline = payload.publishedAt + hours * 3600000;
      const due = payload.phase === "publication" || now < deadline ? Math.max(deadline, now + 1) : null;
      const { attempts, ...work } = payload;
      await this.repository.advance(job, { ...work, phase: "overdue" }, due);
    } catch {
      await this.recordFailure(job, payload);
    }
  }
  async recordFailure(job, payload) {
    const attempts = (payload?.attempts ?? 0) + 1;
    const exhausted = !payload || !Number.isInteger(attempts) || attempts < 1 || attempts > RETRY_DELAYS_MS.length;
    let next = { ...payload, attempts };
    let due = exhausted ? null : this.now() + RETRY_DELAYS_MS[attempts - 1];
    if (exhausted && payload?.reviewId && payload.phase === "publication") {
      const hours = responseOverdueHours(process.env.REVIEW_RESPONSE_OVERDUE_HOURS);
      next = { reviewId: payload.reviewId, publishedAt: payload.publishedAt, phase: "overdue" };
      due = Math.max(payload.publishedAt + hours * 3600000, this.now() + 1);
    }
    const result = await this.repository.advance(job, next, due);
    if (result?.affected === 0) return; // A concurrent worker already advanced this version.
    this.log({ workId: job.id, phase: payload?.phase, reviewId: payload?.reviewId,
      propertyId: payload?.propertyId, host: payload?.host, windowEnd: payload?.end, attempts },
      exhausted ? "REVIEW_ALERT_WORK_EXHAUSTED" : "REVIEW_ALERT_PROCESSING_FAILED");
  }

  async scan(job, payload, now) {
    const host = payload.host ?? await this.repository.nextHost(payload.afterHost);
    if (!host) {
      await this.repository.advance(job, payload, null);
      return;
    }
    const options = { ...this.trendOptions(payload), afterProperty: payload.afterProperty };
    const rows = await this.repository.trend(host, options);
    const retries = [];
    for (const trend of rows.slice(0, 25)) {
      try { await this.deliverTrend(host, options, trend); }
      catch {
        retries.push({ payload: { end: payload.end, host, propertyId: trend.property_id, attempts: 1 },
          dueAt: now + RETRY_DELAYS_MS[0] });
      }
    }
    const { attempts, ...work } = payload;
    const next = rows.length > 25 ? { ...work, host, afterProperty: rows[24].property_id } :
      { end: payload.end, afterHost: host };
    const result = await this.repository.advance(job, next, now + 1, retries);
    if (result?.affected === 0) return;
    return { id: job.id, version: job.version + 1, payload: JSON.stringify(next) };
  }

  trendOptions(payload) {
    return { ...readTrendPolicy(), endExclusive: payload.end, currentStart: payload.end - 30 * DAY,
      previousStart: payload.end - 60 * DAY, offset: 0, status: "DECLINING" };
  }

  async deliverTrend(host, options, trend) {
    const make = value => ReviewAlertRules.decliningRating({ trend: value, recipientUserId: host, ...options });
    const event = make(trend);
    if (!event) return;
    const complete = await this.send({ ...event, previousRating: trend.previous_average_rating, currentRating: trend.current_average_rating }, async () => {
      const [fresh] = await this.repository.trend(host, { ...options, afterProperty: undefined, propertyId: trend.property_id });
      return make(fresh)?.eventKey === event.eventKey;
    }, true);
    if (!complete) throw new Error("Trend alert delivery incomplete.");
  }
}
