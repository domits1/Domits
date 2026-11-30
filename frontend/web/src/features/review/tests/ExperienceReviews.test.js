import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ExperienceReviews from "../components/ExperienceReviews";
import { getProviderExperienceReviews } from "../services/experienceReviews";
import { requestReview } from "../services/reviewAPI";

jest.mock("../services/reviewAPI", () => ({ requestReview: jest.fn() }));
const review = (id = "one", overrides = {}) => ({ id, booking_id: id, review_type: "GUEST_TO_EXPERIENCE",
  reviewee_user_id: "provider", status: "PUBLISHED", publication_status: "PUBLISHED",
  overall_rating: 4.5, title: `Feedback ${id}`, public_review: "A lovely experience", created_at: 1800000000000,
  verification_status: "VERIFIED_STAY", private_feedback: "SECRET", ...overrides });
const ok = data => ({ ok: true, json: async () => data });
function serve(rows = [review()]) {
  requestReview.mockImplementation(async (method, query) => query.scope === "received" ? ok(rows)
    : ok({ booking_id: query.bookingId, next_offset: null, reviews: rows.filter(row => row.booking_id === query.bookingId)
      .map(row => ({ ...row, category_ratings: { experience_quality: 5, communication: 4 } })) }));
}
beforeEach(() => { jest.clearAllMocks(); serve(); });

test("renders published ratings, categories and verified feedback without private fields or reply form", async () => {
  render(<ExperienceReviews userId="provider" />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  expect(await screen.findByText("Feedback one")).toBeInTheDocument();
  expect(screen.getAllByLabelText("4.5 out of 5 stars")).toHaveLength(2);
  expect(screen.getAllByText("5.0").length).toBeGreaterThan(0);
  expect(screen.getByText("Verified participant")).toBeInTheDocument();
  expect(screen.getByText("(1 review)")).toBeInTheDocument();
  expect(screen.queryByText("SECRET")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reply" })).not.toBeInTheDocument();
});
test("isolates providers, review types and unpublished reviews before category requests", async () => {
  serve([review(), review("other", { reviewee_user_id: "other-provider" }),
    review("property", { review_type: "GUEST_TO_PROPERTY" }), review("host", { review_type: "GUEST_TO_HOST" }),
    review("draft", { status: "DRAFT" }), review("hidden", { publication_status: "UNPUBLISHED" })]);
  const result = await getProviderExperienceReviews("provider");
  expect(result.map(row => row.id)).toEqual(["one"]);
  expect(JSON.stringify(result)).not.toContain("SECRET");
  expect(requestReview).toHaveBeenCalledTimes(2);
  expect(requestReview).toHaveBeenLastCalledWith("GET", expect.objectContaining({ bookingId: "one" }), undefined, expect.any(AbortSignal));
});
test("filters experience scores, resets pagination and handles missing categories", async () => {
  serve([review(), review("two", { overall_rating: 3 }), review("three"), review("four")]);
  render(<ExperienceReviews userId="provider" />);
  await screen.findByText("Feedback one");
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.change(screen.getByLabelText("Filter by experience"), { target: { value: "two" } });
  expect(screen.getByText("Feedback two")).toBeInTheDocument();
  expect(screen.queryByText("Feedback one")).not.toBeInTheDocument();
  expect(screen.getByText("Showing 1–1 of 1 experience reviews")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
  expect(screen.getAllByText("3.0")).toHaveLength(2);
  expect(screen.getAllByText("—").length).toBeGreaterThan(0);
});
test("shows a clear empty state and never requests public categories without owned reviews", async () => {
  serve([]); render(<ExperienceReviews userId="provider" />);
  expect(await screen.findByText(/haven’t received any published experience/)).toBeInTheDocument();
  expect(screen.getByText("(0 reviews)")).toBeInTheDocument();
  expect(requestReview).toHaveBeenCalledTimes(1);
});
test.each(["received", "experience-public"])("handles %s API errors and retries", async scope => {
  serve(); const success = requestReview.getMockImplementation();
  requestReview.mockImplementation((method, query) => query.scope === scope ? Promise.resolve({ ok: false }) : success(method, query));
  render(<ExperienceReviews userId="provider" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load");
  expect(screen.queryByText("Feedback one")).not.toBeInTheDocument();
  serve(); fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Feedback one")).toBeInTheDocument();
});
test("hides prior provider data immediately and ignores late account responses", async () => {
  const { rerender } = render(<ExperienceReviews userId="provider" />);
  await screen.findByText("Feedback one");
  const pending = [];
  requestReview.mockImplementation(() => new Promise(resolve => { pending.push(resolve); }));
  rerender(<ExperienceReviews userId="second" />);
  expect(screen.queryByText("Feedback one")).not.toBeInTheDocument();
  rerender(<ExperienceReviews userId="third" />);
  pending[0](ok([]));
  await waitFor(() => expect(screen.queryByText("Feedback one")).not.toBeInTheDocument());
});
test("rejects malformed subject data and does not merge unowned public reviews", async () => {
  requestReview.mockResolvedValueOnce(ok([review()])).mockResolvedValueOnce(ok({ booking_id: "wrong", reviews: [], next_offset: null }));
  await expect(getProviderExperienceReviews("provider")).rejects.toThrow("Could not load");
  requestReview.mockResolvedValueOnce(ok([review()])).mockResolvedValueOnce(ok({ booking_id: "one", next_offset: null,
    reviews: [{ id: "stranger", category_ratings: { experience_quality: 1 } }] }));
  expect((await getProviderExperienceReviews("provider"))[0].category_ratings).toEqual({});
});

test("aborts stalled requests with a retryable error", async () => {
  jest.useFakeTimers();
  requestReview.mockImplementation((method, query, body, signal) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("aborted")));
  }));
  const result = getProviderExperienceReviews("provider");
  const assertion = expect(result).rejects.toThrow("aborted");
  jest.advanceTimersByTime(15000);
  await assertion;
  jest.useRealTimers();
});
