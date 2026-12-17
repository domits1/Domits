import { ReviewGuestAlertCandidateService } from "./reviewGuestAlertCandidateService.js";
import { ReviewAdminAlertCandidateService } from "./reviewAdminAlertCandidateService.js";
import { ReviewAlertRules, responseOverdueHours } from "../model/reviewAlertRules.js";
import { readTrendPolicy } from "../model/ratingTrends.js";
import { ReviewAlertWorkRepository, adminReviewAlertWorkId, guestReviewAlertWorkId } from "../../data/reviewAlertWorkRepository.js";
import { ReviewAlertNotificationService } from "./reviewAlertNotificationService.js";
const DAY = 86400000;
const RETRY_DELAY_MS = 60_000;
const MAX_ATTEMPTS = 3;

export class ReviewAlertProcessingService {
  constructor({ repository = new ReviewAlertWorkRepository(), delivery = new ReviewAlertNotificationService(), adminCandidates = new ReviewAdminAlertCandidateService(), guestCandidates = new ReviewGuestAlertCandidateService(), now = Date.now } = {}) {
    Object.assign(this, { repository, delivery, adminCandidates, guestCandidates, now });
  }
  async afterGuestEvent(type, reviewId, responseId) {
    try {
      const job = await this.repository.find(guestReviewAlertWorkId(type, reviewId, responseId));
      if (job && job.due_at != null) await this.process(job);
    } catch { this.log(); }
  }
  async afterAdminEvent(type, reviewId, flagId) {
    try {
      const job = await this.repository.find(adminReviewAlertWorkId(type, reviewId, flagId));
      if (job && job.due_at != null) await this.process(job);
    } catch { this.log(); } // Durable work remains available to the scheduled worker.
  }
  async afterPublication(review) {
    try {
      const job = await this.repository.find(review.id);
      if (job && JSON.parse(job.payload).phase === "publication") await this.process(job);
    } catch { this.log(); } // Committed publication must survive notification failure.
  }
  async run() {
    await this.repository.seed(Math.floor(this.now() / DAY) * DAY);
    const jobs = await this.repository.due(this.now());
    for (const job of jobs) {
      try { await this.process(job); }
      catch { this.log({ workId: job.id }); }
    }
    return { processed: jobs.length };
  }
  log(details = {}, event = "REVIEW_ALERT_PROCESSING_FAILED") {
    console.error(JSON.stringify({ event, ...details, requiresReconciliation: true }));
  }
  async send(event, isEligible) {
    if (!event) return;
    const results = await this.delivery.deliver(event, { isEligible });
    if (results.some(result => result.status === "FAILED")) throw new Error("Alert delivery incomplete.");
  }
  async process(job) {
    let payload;
    try {
      payload = JSON.parse(job.payload);
      const now = this.now();
      if (payload.phase === "guest") {
        for (const event of await this.guestCandidates.evaluate(payload)) await this.send(
          { ...event, ...(payload.responseId ? { responseId: payload.responseId } : {}) }, async () =>
            (await this.guestCandidates.evaluate(payload)).some(fresh => fresh.eventKey === event.eventKey));
        return await this.repository.advance(job, payload, null);
      }
      if (payload.phase === "admin") {
        const candidates = await this.adminCandidates.evaluate(payload);
        let failed = false;
        for (const event of candidates) {
          try {
            await this.send({ ...event, ...(payload.flagId ? { flagId: payload.flagId } : {}) }, async () =>
              (await this.adminCandidates.evaluate(payload)).some(fresh => fresh.eventKey === event.eventKey));
          } catch { failed = true; }
        }
        if (failed) throw new Error("Administrator alert delivery incomplete.");
        return await this.repository.advance(job, payload, null);
      }
      if (!payload.reviewId) return await this.scan(job, payload, now);
      const hours = responseOverdueHours(process.env.REVIEW_RESPONSE_OVERDUE_HOURS);
      const input = { ...await this.repository.context(payload.reviewId, now), publishedAt: payload.publishedAt, now, overdueHours: hours };
      const rules = payload.phase === "publication" ? ["newReview", "lowRating"] : ["responseOverdue"];
      for (const rule of rules) {
        const event = ReviewAlertRules[rule](input);
        if (!event) continue;
        await this.send({ ...event, overallRating: input.review.overall_rating }, async () => {
          const fresh = { ...input, ...await this.repository.context(payload.reviewId, this.now()), now: this.now() };
          return ReviewAlertRules[rule](fresh)?.eventKey === event.eventKey;
        });
      }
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
    const exhausted = !payload || attempts >= MAX_ATTEMPTS;
    const result = await this.repository.advance(job, { ...payload, attempts },
      exhausted ? null : this.now() + RETRY_DELAY_MS);
    if (result?.affected === 0) return; // A concurrent worker already advanced this version.
    this.log({ workId: job.id, attempts }, exhausted ? "REVIEW_ALERT_WORK_EXHAUSTED" : "REVIEW_ALERT_PROCESSING_FAILED");
  }

  async scan(job, payload, now) {
    const host = payload.host ?? await this.repository.nextHost(payload.afterHost);
    if (!host) return this.repository.advance(job, payload, null);
    const options = { ...readTrendPolicy(), endExclusive: payload.end, currentStart: payload.end - 30 * DAY,
      previousStart: payload.end - 60 * DAY, offset: 0, afterProperty: payload.afterProperty, status: "DECLINING" };
    const rows = await this.repository.trend(host, options);
    for (const trend of rows.slice(0, 25)) {
      try { await this.deliverTrend(host, options, trend); }
      catch { this.log({ workId: job.id, propertyId: trend.property_id }, "REVIEW_ALERT_SCAN_PROPERTY_SKIPPED"); }
    }
    const { attempts, ...work } = payload;
    await this.repository.advance(job, rows.length > 25 ? { ...work, host, afterProperty: rows[24].property_id } :
      { end: payload.end, afterHost: host }, now + 1);
  }

  async deliverTrend(host, options, trend) {
    const make = value => ReviewAlertRules.decliningRating({ trend: value, recipientUserId: host, ...options });
    const event = make(trend);
    if (!event) return;
    await this.send({ ...event, previousRating: trend.previous_average_rating, currentRating: trend.current_average_rating }, async () => {
      const [fresh] = await this.repository.trend(host, { ...options, offset: 0, propertyId: trend.property_id });
      return make(fresh)?.eventKey === event.eventKey;
    });
  }
}
