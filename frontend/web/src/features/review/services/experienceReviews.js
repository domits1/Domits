import { requestReview } from "./reviewAPI";

export const EXPERIENCE_TOPICS = [["experience_quality", "Experience Quality"], ["service", "Service"],
  ["communication", "Communication"], ["value", "Value"]];
const score = value => Number.isFinite(value) && value >= 1 && value <= 5;
const failure = () => new Error("Could not load your experience reviews. Please try again.");

async function read(query, signal) {
  if (signal?.aborted) throw failure();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await requestReview("GET", query, undefined, controller.signal);
    if (!response.ok) throw failure();
    return await response.json();
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", abort); }
}

export async function getProviderExperienceReviews(userId, signal) {
  if (!userId) throw failure();
  const data = await read({ scope: "received" }, signal);
  if (!Array.isArray(data)) throw failure();
  // The authenticated received scope is the ownership boundary; never discover subjects from public data.
  const owned = data.filter(review => review?.review_type === "GUEST_TO_EXPERIENCE"
    && review.reviewee_user_id === userId && review.status === "PUBLISHED"
    && review.publication_status === "PUBLISHED");
  if (owned.some(review => typeof review.id !== "string" || !review.id
    || typeof review.booking_id !== "string" || !review.booking_id || !score(review.overall_rating)
    || typeof review.public_review !== "string" || typeof review.title !== "string"
    || !Number.isFinite(Number(review.created_at)) || Number(review.created_at) <= 0
    || !Number.isFinite(new Date(Number(review.created_at)).getTime()))) throw failure();
  const byBooking = new Map();
  for (const review of owned) {
    if (!byBooking.has(review.booking_id)) byBooking.set(review.booking_id, new Set());
    byBooking.get(review.booking_id).add(review.id);
  }
  const subjects = [...byBooking.keys()];
  const ratings = new Map();
  let index = 0;
  // Bound fan-out; public category rows are joined by owned review ID, never added to the provider's list.
  await Promise.all(Array.from({ length: Math.min(3, subjects.length) }, async () => {
    while (index < subjects.length) {
      const bookingId = subjects[index++];
      const wanted = new Set(byBooking.get(bookingId));
      let offset = 0;
      do {
        const payload = await read({ scope: "experience-public", bookingId, limit: "100", offset: String(offset) }, signal);
        if (payload?.booking_id !== bookingId || !Array.isArray(payload.reviews)
          || payload.reviews.length > 100 || !(payload.next_offset === null
            || (payload.next_offset === offset + 100 && payload.next_offset <= 100000))) throw failure();
        for (const review of payload.reviews) {
          if (!wanted.has(review?.id)) continue;
          if (!review.category_ratings || EXPERIENCE_TOPICS.some(([key]) =>
            review.category_ratings[key] !== undefined && !score(review.category_ratings[key]))) throw failure();
          ratings.set(review.id, review.category_ratings);
          wanted.delete(review.id);
        }
        offset = payload.next_offset;
      } while (offset !== null && wanted.size);
    }
  }));
  return owned.map(review => ({ id: review.id, booking_id: review.booking_id,
    overall_rating: review.overall_rating, title: review.title, public_review: review.public_review,
    created_at: Number(review.created_at), verified: review.verification_status === "VERIFIED_STAY",
    category_ratings: ratings.get(review.id) || {} }))
    .sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
}
