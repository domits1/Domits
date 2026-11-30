import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Auth } from "aws-amplify";
import userEvent from "@testing-library/user-event";
import ReviewPage from "../views/ReviewPage";
import { buildPropertySummary } from "../../guestdashboard/services/propertySummaryService";
jest.mock("../../guestdashboard/services/propertySummaryService", () => ({ buildPropertySummary: jest.fn() }));
import { getGuestBookings } from "../../guestdashboard/services/bookingAPI";
import GuestReviews from "../views/GuestReviews";
import {
  createReview,
  publishReview,
  requestReview,
  getEditableReview,
  updateReview,
} from "../services/reviewAPI";

const mockNavigate = jest.fn();

const openExperienceForm = async () => {
  mockSearch = "?bookingId=reservation-1&review_type=GUEST_TO_EXPERIENCE";
  render(<ReviewPage />);
  await screen.findByRole("heading", { name: "Write an Experience Review" });
};
const fillExperienceForm = () => {
  fireEvent.click(screen.getByRole("radio", { name: "4 stars: Great" }));
  fireEvent.change(screen.getByLabelText(/Review title/), { target: { value: "Amazing experience!" } });
  fireEvent.change(screen.getByLabelText(/Your review/), { target: { value: " Helpful service. " } });
  ["Experience Quality", "Service", "Communication", "Value"].forEach(label =>
    fireEvent.click(screen.getByRole("radio", { name: `${label}: 5 stars` })));
};
it("matches the experience layout and submits configured categories for moderation", async () => {
  publishReview.mockResolvedValueOnce({ status: "PENDING_APPROVAL", publication_status: "UNPUBLISHED" });
  await openExperienceForm(); fillExperienceForm();
  expect(screen.getByRole("heading", { name: "Your experience" })).toBeInTheDocument();
  expect(screen.getByLabelText(/Your review/)).toHaveAttribute("maxLength", "500");
  expect(screen.queryByRole("radio", { name: "Hospitality: 5 stars" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Submit Experience Review" }));
  await screen.findByRole("heading", { name: "Your experience review is awaiting approval" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ bookingId: "reservation-1", reviewType: "GUEST_TO_EXPERIENCE",
    rating: 4, title: "Amazing experience!", publicReview: "Helpful service.",
    categoryRatings: { experience_quality: 5, service: 5, communication: 5, value: 5 } }));
});
it("offers only owned completed stays with canonical booking IDs for experience selection", async () => {
  mockSearch = "?review_type=GUEST_TO_EXPERIENCE";
  getGuestBookings.mockResolvedValue([booking, { ...booking, id: "future", departuredate: Date.now() + 86400000 },
    { ...booking, id: "other", guestid: "other" }, { ...booking, id: "cancelled", status: "Cancelled" },
    { ...booking, id: undefined, paymentid: "payment-only" }]);
  render(<ReviewPage />);
  fireEvent.click(await screen.findByRole("button", { name: /Booking #reservation-1/ }));
  expect(mockNavigate).toHaveBeenCalledWith("/review?bookingId=reservation-1&review_type=GUEST_TO_EXPERIENCE");
  expect(screen.queryByText(/Booking #(future|other|cancelled|payment-only)/)).not.toBeInTheDocument();
});
it("shows an empty experience selection without invented details", async () => {
  mockSearch = "?review_type=GUEST_TO_EXPERIENCE"; getGuestBookings.mockResolvedValue([]);
  render(<ReviewPage />);
  expect(await screen.findByRole("status")).toHaveTextContent("No eligible completed experiences");
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});
it("preserves experience feedback after API errors and locks the type after a duplicate", async () => {
  createReview.mockRejectedValueOnce(new Error("Try again later"))
    .mockRejectedValueOnce(Object.assign(new Error("Already reviewed"), { status: 409 }));
  await openExperienceForm(); fillExperienceForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Experience Review" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again later");
  expect(screen.getByLabelText(/Your review/)).toHaveValue(" Helpful service. ");
  fireEvent.click(screen.getByRole("button", { name: "Submit Experience Review" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Already reviewed"));
  expect(screen.getByRole("button", { name: "Submit Experience Review" })).toBeDisabled();
});
it("validates experience categories and prevents concurrent submission", async () => {
  await openExperienceForm(); fillExperienceForm();
  fireEvent.click(screen.getByText("Experience Review", { selector: "summary" }));
  fireEvent.click(screen.getByRole("radio", { name: "Property Review" }));
  fireEvent.click(screen.getByRole("radio", { name: "Experience Review" }));
  expect(screen.getByLabelText(/Your review/)).toHaveValue("");
  fillExperienceForm();
  createReview.mockReturnValueOnce(new Promise(() => {}));
  const form = screen.getByRole("button", { name: "Submit Experience Review" }).closest("form");
  fireEvent.submit(form); fireEvent.submit(form);
  expect(createReview).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("radio", { name: "Property Review", hidden: true })).toBeDisabled();
});
it.each(["rating", "title", "review", "category"])("validates required experience %s", async missing => {
  await openExperienceForm();
  if (missing !== "rating") fireEvent.click(screen.getByRole("radio", { name: "4 stars: Great" }));
  if (missing !== "title") fireEvent.change(screen.getByLabelText(/Review title/), { target: { value: "Stay" } });
  if (missing !== "review") fireEvent.change(screen.getByLabelText(/Your review/), { target: { value: "Helpful" } });
  if (missing !== "category") ["Experience Quality", "Service", "Communication", "Value"].forEach(label =>
    fireEvent.click(screen.getByRole("radio", { name: `${label}: 5 stars` })));
  fireEvent.click(screen.getByRole("button", { name: "Submit Experience Review" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(createReview).not.toHaveBeenCalled();
});
it("labels experience history and links to the authenticated experience selector", async () => {
  requestReview.mockImplementation(async (_method, query) => ({ ok: true, json: async () => query.scope === "written"
    ? [{ id: "experience-review", review_type: "GUEST_TO_EXPERIENCE", title: "My stay experience", public_review: "Helpful service", status: "PENDING_APPROVAL" }] : [] }));
  render(<GuestReviews />);
  expect(await screen.findByText("Experience Review")).toBeInTheDocument();
  expect(screen.getByText("Awaiting moderation")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Review an experience" }));
  expect(mockNavigate).toHaveBeenCalledWith("/review?review_type=GUEST_TO_EXPERIENCE");
});

const openHostForm = async () => {
  render(<ReviewPage />);
  fireEvent.click(await screen.findByRole("radio", { name: "Host Review" }));
};
const fillHostForm = () => {
  fireEvent.click(screen.getByRole("radio", { name: "5 stars: Amazing" }));
  fireEvent.change(screen.getByLabelText(/Review title/), { target: { value: "Helpful host" } });
  fireEvent.change(screen.getByLabelText(/Written review/), { target: { value: " Welcoming and responsive. " } });
  ["Communication", "Responsiveness", "Hospitality"].forEach(label =>
    fireEvent.click(screen.getByRole("radio", { name: `${label}: 4 stars` })));
};

it("switches between property and host categories without carrying mixed feedback", async () => {
  await openHostForm();
  expect(screen.getByRole("heading", { name: "Review your host" })).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Cleanliness: 4 stars" })).not.toBeInTheDocument();
  fillHostForm();
  fireEvent.click(screen.getByRole("radio", { name: "Property Review" }));
  expect(screen.getByRole("radio", { name: "Cleanliness: 4 stars" })).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Hospitality: 4 stars" })).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Written review/)).toHaveValue("");
  expect(screen.getByRole("radio", { name: "Communication: 4 stars" })).not.toBeChecked();
});

it("submits host ratings separately and confirms moderation without claiming publication", async () => {
  publishReview.mockResolvedValueOnce({ status: "PENDING_APPROVAL", publication_status: "UNPUBLISHED" });
  await openHostForm(); fillHostForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Host Review" }));
  await screen.findByRole("heading", { name: "Your host review is awaiting approval" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ bookingId: "reservation-1",
    reviewType: "GUEST_TO_HOST", rating: 5, title: "Helpful host", publicReview: "Welcoming and responsive.",
    categoryRatings: { communication: 4, responsiveness: 4, hospitality: 4 } }));
  expect(publishReview).toHaveBeenCalledWith("review-1");
  fireEvent.click(screen.getByRole("button", { name: "Review the property" }));
  expect(screen.getByRole("radio", { name: "Host Review" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Submit review" })).toBeEnabled();
});

it.each(["rating", "title", "review", "category"])("validates host %s before submission", async missing => {
  await openHostForm();
  if (missing !== "rating") fireEvent.click(screen.getByRole("radio", { name: "5 stars: Amazing" }));
  if (missing !== "title") fireEvent.change(screen.getByLabelText(/Review title/), { target: { value: "Host" } });
  if (missing !== "review") fireEvent.change(screen.getByLabelText(/Written review/), { target: { value: "Helpful" } });
  if (missing !== "category") ["Communication", "Responsiveness", "Hospitality"].forEach(label =>
    fireEvent.click(screen.getByRole("radio", { name: `${label}: 4 stars` })));
  fireEvent.click(screen.getByRole("button", { name: "Submit Host Review" }));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(createReview).not.toHaveBeenCalled();
  if (missing === "category") expect(screen.getByRole("radio", { name: "Communication: 1 stars" })).toHaveFocus();
});

it("locks host submissions after a duplicate but still permits property reviews", async () => {
  createReview.mockRejectedValueOnce(Object.assign(new Error("Already reviewed"), { status: 409 }));
  await openHostForm(); fillHostForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Host Review" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Already reviewed");
  expect(screen.getByRole("button", { name: "Submit Host Review" })).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Property Review" }));
  expect(screen.getByRole("button", { name: "Submit review" })).toBeEnabled();
  expect(createReview).toHaveBeenCalledTimes(1);
});

it("keeps host input after a server error and allows retry", async () => {
  createReview.mockRejectedValueOnce(new Error("Try later"));
  await openHostForm(); fillHostForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Host Review" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try later");
  expect(screen.getByLabelText(/Written review/)).toHaveValue(" Welcoming and responsive. ");
  expect(screen.getByRole("button", { name: "Submit Host Review" })).toBeEnabled();
  expect(publishReview).not.toHaveBeenCalled();
});

it("prevents rapid duplicate submission and type switching during a request", async () => {
  createReview.mockReturnValueOnce(new Promise(() => {}));
  await openHostForm(); fillHostForm();
  const button = screen.getByRole("button", { name: "Submit Host Review" });
  fireEvent.submit(button.closest("form")); fireEvent.submit(button.closest("form"));
  expect(createReview).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("radio", { name: "Property Review" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
});

it("retries the saved host draft without creating another review", async () => {
  publishReview.mockRejectedValueOnce(new Error("Connection lost"))
    .mockResolvedValueOnce({ status: "PENDING_APPROVAL", publication_status: "UNPUBLISHED" });
  await openHostForm(); fillHostForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Host Review" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry publication" }));
  await screen.findByRole("heading", { name: "Your host review is awaiting approval" });
  expect(createReview).toHaveBeenCalledTimes(1);
  expect(publishReview).toHaveBeenCalledTimes(2);
});

it("supports keyboard selection of the host option and rating controls", async () => {
  render(<ReviewPage />);
  const host = await screen.findByRole("radio", { name: "Host Review" });
  host.focus();
  await userEvent.keyboard(" ");
  expect(host).toBeChecked();
  const communication = screen.getByRole("radio", { name: "Communication: 4 stars" });
  communication.focus();
  await userEvent.keyboard(" ");
  expect(communication).toBeChecked();
});

it.each([
  ["GUEST_TO_HOST", { hospitality: 5 }],
  ["GUEST_TO_RESERVATION", { booking_experience: 5 }],
  ["GUEST_TO_EXPERIENCE", { experience_quality: 5 }],
])("sends %s and retains conflict status through the shared API utility", async (reviewType, categoryRatings) => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 409, text: async () => '{"message":"Duplicate"}' });
  try {
    await expect(api.createReview({ bookingId: "b1", reviewType, rating: 4,
      title: "Helpful experience", publicReview: "Helpful", categoryRatings }))
      .rejects.toMatchObject({ status: 409 });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({ review_type: reviewType,
      category_ratings: categoryRatings });
  } finally { global.fetch = originalFetch; }
});

it("previews hovered stars without changing the selected rating", async () => {
  render(<ReviewPage />);
  await screen.findByRole("group", { name: "Overall experience (required)" });
  const radios = screen.getAllByRole("radio", { name: /^[1-5] / });
  const stars = () => radios.map(radio => radio.parentElement.querySelector("span").textContent).join("");
  fireEvent.mouseEnter(radios[3].parentElement);
  expect(stars()).toBe("★★★★☆");
  expect(radios.every(radio => !radio.checked)).toBe(true);
  fireEvent.mouseLeave(radios[3].parentElement.parentElement);
  expect(stars()).toBe("☆☆☆☆☆");
  fireEvent.click(radios[1]);
  fireEvent.mouseEnter(radios[4].parentElement);
  expect(stars()).toBe("★★★★★");
  expect(radios[1]).toBeChecked();
  fireEvent.mouseLeave(radios[4].parentElement.parentElement);
  expect(stars()).toBe("★★☆☆☆");
  expect(screen.getByText(/^2 out of 5 stars/)).toBeInTheDocument();
});

it.each([1, 2, 3, 4, 5])("applies the %s-star palette during selection and hover", async (rating) => {
  render(<ReviewPage />);
  const group = await screen.findByRole("group", { name: "Overall experience (required)" });
  const radios = screen.getAllByRole("radio", { name: /^[1-5] / });
  fireEvent.click(radios[rating - 1]);
  expect(group).toHaveAttribute("data-rating", String(rating));
  expect(group.querySelectorAll('[data-filled="true"]')).toHaveLength(rating);
  const preview = rating === 5 ? 1 : rating + 1;
  fireEvent.mouseEnter(radios[preview - 1].parentElement);
  expect(group).toHaveAttribute("data-rating", String(preview));
  expect(radios[rating - 1]).toBeChecked();
  fireEvent.mouseLeave(radios[preview - 1].parentElement.parentElement);
  expect(group).toHaveAttribute("data-rating", String(rating));
});

it("retries publication without creating another draft", async () => {
  publishReview.mockRejectedValueOnce(new Error("Publication unavailable"));
  await submitReview();
  await screen.findByRole("heading", { name: "Your review is saved" });
  expect(screen.getByRole("alert")).toHaveTextContent("Publication unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Retry publication" }));
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview).toHaveBeenCalledTimes(1);
  expect(publishReview).toHaveBeenCalledTimes(2);
  expect(publishReview).toHaveBeenLastCalledWith("review-1");
  fireEvent.click(screen.getByRole("button", { name: "View my reviews" }));
  expect(mockNavigate).toHaveBeenCalledWith("/guestdashboard/reviews");
});

it("confirms submission for approval without claiming the review is published", async () => {
  publishReview.mockResolvedValueOnce({ status: "PENDING_APPROVAL", publication_status: "UNPUBLISHED" });
  await submitReview();
  await screen.findByRole("heading", { name: "Your review is awaiting approval" });
  expect(screen.queryByRole("heading", { name: "Your review is published" })).not.toBeInTheDocument();
  expect(createReview).toHaveBeenCalledTimes(1);
});

it("does not publish when creation fails", async () => {
  createReview.mockRejectedValueOnce(new Error("Save failed"));
  await submitReview();
  expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
  expect(publishReview).not.toHaveBeenCalled();
});

it("blocks resubmission when the saved review ID cannot be confirmed", async () => {
  createReview.mockResolvedValueOnce({});
  await submitReview();
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(publishReview).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Submit review" })).toBeNull();
});

it.each([
  { ok: false, payload: { message: "Access denied" } },
  { ok: true, payload: { status: "DRAFT", publication_status: "UNPUBLISHED" } },
  { ok: true, payload: { status: "PUBLISHED", publication_status: "PUBLISHED" } },
  { ok: true, payload: { status: "PENDING_APPROVAL", publication_status: "UNPUBLISHED" } },
])("validates the publication API response: %o", async ({ ok, payload }) => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok, text: async () => JSON.stringify(payload) });
  try {
    const result = api.publishReview("review/1");
    if (ok && ["PUBLISHED", "PENDING_APPROVAL"].includes(payload.status)) await expect(result).resolves.toEqual(payload);
    else await expect(result).rejects.toThrow();
    expect(global.fetch).toHaveBeenCalledWith(
      `${api.API_REVIEW_BASE}/reviews/review%2F1/publish`,
      { method: "POST", headers: { Authorization: "id-token" } }
    );
  } finally { global.fetch = originalFetch; }
});
let mockSearch;

jest.mock("aws-amplify", () => ({
  Auth: { currentUserInfo: jest.fn() },
}));
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  Link: ({ children, to, ...props }) => <a href={to} {...props}>{children}</a>,
  NavLink: ({ children, to, className }) => <a href={to} className={typeof className === "function" ? className({ isActive: false }) : className}>{children}</a>,
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: "/review", search: mockSearch, state: null }),
}));
jest.mock("../../guestdashboard/services/bookingAPI", () => ({
  getGuestBookings: jest.fn(),
}));
jest.mock("../services/reviewAPI", () => ({
  createReview: jest.fn(),
  publishReview: jest.fn(),
  requestReview: jest.fn(),
  getEditableReview: jest.fn(),
  updateReview: jest.fn(),
}));
jest.mock("../../../services/getAccessToken", () => ({
  getIdToken: async () => "id-token",
}));

const booking = {
  id: "reservation-1",
  guestid: "guest-1",
  status: "Paid",
  departuredate: Date.now() - 60000,
};

it.each([false, true])("prefills editing and preserves changes on failure: %s", async (fails) => {
  mockSearch = "?reviewId=review-1";
  getEditableReview.mockResolvedValue({ id: "review-1", overall_rating: 4,
    public_review: "Original\nreview", updated_at: 123 });
  updateReview.mockImplementation(async () => { if (fails) throw new Error("Editing period ended."); });
  render(<ReviewPage />);
  const textarea = await screen.findByRole("textbox", { name: "Written review (required)" });
  expect(textarea).toHaveValue("Original\nreview");
  expect(screen.queryByLabelText("Private Feedback to Domits")).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Review title (required)" })).not.toBeInTheDocument();
  expect(screen.getAllByRole("radio", { name: /^[1-5] / })[3]).toBeChecked();
  expect(getGuestBookings).not.toHaveBeenCalled();
  fireEvent.change(textarea, { target: { value: "Updated review" } });
  fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(updateReview).toHaveBeenCalledWith({ reviewId: "review-1",
    rating: 5, publicReview: "Updated review", updatedAt: 123 }));
  if (fails) {
    await screen.findByText("Editing period ended.");
  } else {
    await screen.findByRole("heading", { name: "Review updated" });
    expect(screen.getByText("Your changes have been saved as a draft for review.")).toBeInTheDocument();
  }
  expect(screen.queryByRole("textbox", { name: "Written review (required)" })?.value).toBe(fails ? "Updated review" : undefined);
  expect(createReview).not.toHaveBeenCalled();
});

it("shows the server's edit eligibility error", async () => {
  mockSearch = "?reviewId=review-1";
  getEditableReview.mockRejectedValue(new Error("You can only edit your own reviews."));
  render(<ReviewPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("You can only edit your own reviews.");
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
});

it.each(["", " \n\t ", "x".repeat(501), "Stay\u0000"])(
  "shows a field error for invalid written content: %p", async (value) => {
    render(<ReviewPage />);
    const textarea = await screen.findByRole("textbox", { name: "Written review (required)" });
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
    fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
    fireEvent.change(textarea, { target: { value } });
    screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveFocus();
    expect(createReview).not.toHaveBeenCalled();
  }
);

it.each(["x", "x".repeat(500), "Quiet room.\nBusy street.", "Café 😊 & O'Brien < 10"])(
  "submits valid written content without losing special characters: %p", async (value) => {
    render(<ReviewPage />);
    const textarea = await screen.findByRole("textbox", { name: "Written review (required)" });
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
    fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
    fireEvent.change(textarea, { target: { value } });
    screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
    await waitFor(() => expect(createReview).toHaveBeenCalledWith(expect.objectContaining({
      bookingId: booking.id, publicReview: value,
    })));
  }
);

it("preserves written content when rating validation or submission fails", async () => {
  createReview.mockRejectedValue(new Error("Please try again."));
  render(<ReviewPage />);
  const textarea = await screen.findByRole("textbox", { name: "Written review (required)" });
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
  const value = "Quiet room.\nBusy street.";
  fireEvent.change(textarea, { target: { value } });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  expect(textarea).toHaveValue(value);
  expect(createReview).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  await screen.findByText("Please try again.");
  expect(textarea).toHaveValue(value);
});

it.each([true, false])("renders plain text and gates the edit action: %s", async (can_edit) => {
  const content = "<img src=x alt=unsafe onerror=alert(1)>";
  requestReview.mockImplementation(async (_method, query) => ({
    ok: true, json: async () => query.scope === "written"
      ? [{ id: "review-1", title: "Overall experience: 4/5", content, date: Date.now(),
        can_edit, edit_expires_at: Date.now() + 60000 }] : [],
  }));
  render(<GuestReviews />);
  expect(await screen.findByText(content)).toBeTruthy();
  expect(screen.queryByRole("img", { name: "unsafe" })).toBeNull();
  expect(Boolean(screen.queryByRole("button", { name: "Edit review" }))).toBe(can_edit);
});

beforeEach(() => {
  jest.clearAllMocks();
  buildPropertySummary.mockResolvedValue({});
  mockSearch = "?bookingId=reservation-1";
  Auth.currentUserInfo.mockResolvedValue({ attributes: { sub: booking.guestid } });
  getGuestBookings.mockResolvedValue([{ ...booking }]);
  createReview.mockResolvedValue({ id: "review-1" });
  publishReview.mockResolvedValue({ status: "PUBLISHED", publication_status: "PUBLISHED" });
});

it("hides the form while eligibility is being checked", () => {
  getGuestBookings.mockReturnValue(new Promise(() => {}));
  render(<ReviewPage />);
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
});

it.each([
  { status: "Paid", departuredate: Date.now() + 86400000 },
  { status: "Declined" },
  { status: "Awaiting Payment" },
  { status: "Cancelled" },
  { departuredate: "invalid" },
  { guestid: "another-guest" },
])("hides the form for an ineligible booking: %o", async (changes) => {
  getGuestBookings.mockResolvedValue([{ ...booking, ...changes }]);
  render(<ReviewPage />);
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
  expect(createReview).not.toHaveBeenCalled();
});

it("rejects direct URLs without a reservation", async () => {
  mockSearch = "";
  render(<ReviewPage />);
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(getGuestBookings).not.toHaveBeenCalled();
});

it("redirects unauthenticated guests without displaying the form", async () => {
  Auth.currentUserInfo.mockResolvedValue(null);
  render(<ReviewPage />);
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/login", { replace: true, state: { returnTo: `/review${mockSearch}` } }));
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
  expect(getGuestBookings).not.toHaveBeenCalled();
});

it("fails closed when the reservation cannot be loaded", async () => {
  getGuestBookings.mockRejectedValue(new Error("Server error"));
  render(<ReviewPage />);
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(screen.getByRole("alert").textContent).toContain("Could not verify");
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
});

const expectedCategoryRatings = { cleanliness: 4, communication: 4, location: 4, checkIn: 4,
  comfort: 4, amenities: 4, value: 4, accuracy: 4 };
const submitReview = async (beforeSubmit = () => {}) => {
  render(<ReviewPage />);
  const textArea = await screen.findByRole("textbox", { name: "Written review (required)" });
  fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
  fireEvent.change(textArea, { target: { value: "Great stay." } });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  beforeSubmit();
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
};

it("submits optional Domits feedback separately from Host feedback", async () => {
  await submitReview(() => {
    const field = screen.getByLabelText("Private Feedback to Domits");
    expect(field).not.toBeRequired();
    expect(field).toHaveAttribute("maxLength", "500");
    expect(field).toHaveAccessibleDescription(/Visible only to you and authorized Domits staff/);
    fireEvent.change(field, { target: { value: "  Platform\r\nconcern  " } });
    fireEvent.change(screen.getByLabelText(/Private feedback for your host/), { target: { value: "Host note" } });
  });
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({
    domitsPrivateFeedback: "Platform\nconcern", privateFeedback: "Host note",
  }));
  expect(publishReview).toHaveBeenCalledWith("review-1");
});

it.each(["", " \n\t "])("allows empty optional Domits feedback: %p", async value => {
  await submitReview(() => fireEvent.change(screen.getByLabelText("Private Feedback to Domits"), {
    target: { value },
  }));
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview.mock.calls[0][0]).not.toHaveProperty("domitsPrivateFeedback");
});

it.each(["Concern\u0000", "x".repeat(501)])("rejects invalid Domits feedback and allows correction: %p", async value => {
  await submitReview(() => fireEvent.change(screen.getByLabelText("Private Feedback to Domits"), {
    target: { value },
  }));
  const field = screen.getByLabelText("Private Feedback to Domits");
  expect(field).toHaveFocus();
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(createReview).not.toHaveBeenCalled();
  expect(publishReview).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "Corrected concern" } });
  expect(field).toHaveAttribute("aria-invalid", "false");
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  await screen.findByRole("heading", { name: "Your review is published" });
});

it("keeps Domits feedback after save failure and disables the field while saving", async () => {
  createReview.mockRejectedValueOnce(new Error("Save failed"));
  await submitReview(() => fireEvent.change(screen.getByLabelText("Private Feedback to Domits"), {
    target: { value: "Platform concern" },
  }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
  const field = screen.getByLabelText("Private Feedback to Domits");
  expect(field).toHaveValue("Platform concern");
  let finishSave;
  createReview.mockReturnValueOnce(new Promise(resolve => { finishSave = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  expect(field).toBeDisabled();
  finishSave({ id: "review-1" });
  await screen.findByRole("heading", { name: "Your review is published" });
});

it("maps Domits and Host feedback to separate authenticated API fields", async () => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => '{"id":"review-1"}' });
  try {
    await api.createReview({ bookingId: booking.id, rating: 5, title: "Stay", publicReview: "Good",
      privateFeedback: "Host note", domitsPrivateFeedback: "Platform concern" });
    const [url, request] = global.fetch.mock.calls[0];
    expect(url).toBe(`${api.API_REVIEW_BASE}/reviews`);
    expect(request.headers.Authorization).toBe("id-token");
    expect(JSON.parse(request.body)).toMatchObject({ private_feedback: "Host note",
      domits_private_feedback: "Platform concern" });
  } finally { global.fetch = originalFetch; }
});

it("submits the reservation and shows confirmation", async () => {
  await submitReview();
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview).toHaveBeenCalledWith({
    bookingId: booking.id,
    rating: 5,
    title: "Great stay",
    publicReview: "Great stay.",
    privateFeedback: "",
    categoryRatings: expectedCategoryRatings,
  });
});

it.each([
  "This reservation already has a review.",
  "Could not submit your review. Please try again.",
])("shows submission failures without confirming success: %s", async (message) => {
  createReview.mockRejectedValue(new Error(message));
  await submitReview();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(message));
  expect(screen.queryByRole("heading", { name: "Your review is published" })).toBeNull();
  expect(screen.getAllByRole("radio", { name: /^[1-5] / })[4].checked).toBe(true);
});

it.each([1, 2, 3, 4, 5])("selects and submits %s stars while retaining the selection during editing", async (rating) => {
  render(<ReviewPage />);
  const text = await screen.findByRole("textbox", { name: "Written review (required)" });
  const radio = screen.getByRole("radio", { name: new RegExp(`^${rating} star`) });
  fireEvent.click(radio);
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
  fireEvent.change(text, { target: { value: "Great stay." } });
  fireEvent.change(screen.getByLabelText(/Private feedback for your host/), { target: { value: "Thanks!" } });
  expect(radio.checked).toBe(true);
  expect(screen.getByText(new RegExp(`^${rating} out of 5 stars`))).toBeTruthy();
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  await waitFor(() => expect(createReview).toHaveBeenCalledWith({
    bookingId: booking.id, rating, title: "Great stay", publicReview: "Great stay.", privateFeedback: "Thanks!",
    categoryRatings: expectedCategoryRatings,
  }));
});

it("shows a required rating error, focuses the input, and clears it after selection", async () => {
  render(<ReviewPage />);
  await screen.findByRole("textbox", { name: "Written review (required)" });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  const radio = screen.getAllByRole("radio", { name: /^[1-5] / })[0];
  expect(screen.getByRole("alert").textContent).toContain("Please select an overall experience");
  expect(radio).toHaveAccessibleDescription(expect.stringContaining("Please select an overall experience"));
  expect(radio).toHaveFocus();
  expect(createReview).not.toHaveBeenCalled();
  fireEvent.click(radio);
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["0", "6", "2.5", "invalid"])("prevents tampered rating %s from submission", async (value) => {
  render(<ReviewPage />);
  const text = await screen.findByRole("textbox", { name: "Written review (required)" });
  const radio = screen.getAllByRole("radio", { name: /^[1-5] / })[0];
  radio.value = value;
  fireEvent.click(radio);
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Great stay" } });
  fireEvent.change(text, { target: { value: "Great stay." } });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  expect(screen.getByRole("alert").textContent).toContain("Please select an overall experience");
  expect(createReview).not.toHaveBeenCalled();
});

it("supports keyboard selection and arrow navigation with native radios", async () => {
  const user = userEvent.setup();
  render(<ReviewPage />);
  await screen.findByRole("group", { name: "Overall experience (required)" });
  screen.getAllByRole("radio", { name: /^[1-5] / })[0].focus();
  await user.keyboard(" ");
  expect(screen.getAllByRole("radio", { name: /^[1-5] / })[0].checked).toBe(true);
  await user.keyboard("{ArrowRight}");
  expect(screen.getAllByRole("radio", { name: /^[1-5] / })[1].checked).toBe(true);
  await user.keyboard("{ArrowLeft}");
  expect(screen.getAllByRole("radio", { name: /^[1-5] / })[0].checked).toBe(true);
});

it("maps the selected rating to overall_rating in the authenticated HTTP request", async () => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, text: async () => JSON.stringify({ id: "review-1", overall_rating: 4 }),
  });
  try {
    const saved = await api.createReview({ bookingId: booking.id, rating: 4, title: "Great stay", publicReview: "Great stay.", privateFeedback: "" });
    const [url, request] = global.fetch.mock.calls[0];
    expect(url).toBe(`${api.API_REVIEW_BASE}/reviews`);
    expect(request.method).toBe("POST");
    expect(request.headers.Authorization).toBe("id-token");
    expect(JSON.parse(request.body)).toEqual({
      booking_id: booking.id, overall_rating: 4, title: "Great stay", public_review: "Great stay.", private_feedback: "",
    });
    expect(saved.overall_rating).toBe(4);
  } finally {
    global.fetch = originalFetch;
  }
});

it.each(["GET", "DELETE"])("uses the authenticated review endpoint for web %s", async (method) => {
  const web = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  try {
    const query = method === "GET" ? { scope: "received" } : { reviewId: "review-1" };
    await web.requestReview(method, query);
    const path = method === "GET" ? "/reviews?scope=received" : "/reviews/review-1";
    expect(global.fetch.mock.calls[0]).toEqual([`${web.API_REVIEW_BASE}${path}`,
      { method, headers: { Authorization: "id-token" } }]);
  } finally { global.fetch = originalFetch; }
});

it("requires a title before submission", async () => {
  render(<ReviewPage />);
  const text = await screen.findByRole("textbox", { name: "Written review (required)" });
  expect(screen.getAllByRole("textbox", { name: "Review title (required)" })).toHaveLength(1);
  fireEvent.click(screen.getAllByRole("radio", { name: /^[1-5] / })[4]);
  fireEvent.change(text, { target: { value: "Great stay." } });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  expect(screen.getByRole("alert").textContent).toContain("review title");
  expect(createReview).not.toHaveBeenCalled();
});

it.each(["GET", "PATCH"])("uses the supported review route for editing: %s", async (method) => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  const review = { id: "review-1", overall_rating: 4, public_review: "Updated", updated_at: 123 };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(review) });
  try {
    const result = method === "GET"
      ? await api.getEditableReview("review-1")
      : await api.updateReview({ reviewId: "review-1", rating: 4, publicReview: "Updated", updatedAt: 123 });
    expect(result).toEqual(review);
    const [url, request] = global.fetch.mock.calls[0];
    expect(url).toBe(`${api.API_REVIEW_BASE}/reviews?reviewId=review-1`);
    expect(request.method).toBe(method);
    if (method === "PATCH") expect(JSON.parse(request.body)).toEqual({ overall_rating: 4, public_review: "Updated", updated_at: 123 });
    expect(request.headers.Authorization).toBe("id-token");
  } finally { global.fetch = originalFetch; }
});

it("keeps legacy reservationId links compatible", async () => {
  mockSearch = `?reservationId=${booking.id}`;
  await submitReview();
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ bookingId: booking.id }));
});

it("gives bookingId precedence over the legacy parameter", async () => {
  mockSearch = `?bookingId=${booking.id}&reservationId=wrong`;
  await submitReview();
  await screen.findByRole("heading", { name: "Your review is published" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ bookingId: booking.id }));
});

it("does not interpret a payment ID as the review booking ID", async () => {
  getGuestBookings.mockResolvedValue([{ ...booking, id: undefined, paymentid: booking.id }]);
  render(<ReviewPage />);
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(createReview).not.toHaveBeenCalled();
});

it("never serializes client-supplied identity or status fields", async () => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => "{}" });
  try {
    await api.createReview({ bookingId: booking.id, rating: 4, title: "Stay", publicReview: "Good", privateFeedback: "Host only",
      reviewer_user_id: "spoof", reviewee_user_id: "spoof", property_id: "spoof", host_id: "spoof",
      status: "PUBLISHED", publication_status: "PUBLISHED", verification_status: "VERIFIED_STAY", review_type: "spoof" });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({
      booking_id: booking.id, overall_rating: 4, title: "Stay", public_review: "Good", private_feedback: "Host only",
    });
  } finally { global.fetch = originalFetch; }
});


it("shows the guest sidebar with Reviews active on the submission page", async () => {
  render(<ReviewPage />);
  await screen.findByRole("textbox", { name: "Written review (required)" });
  expect(screen.getByRole("navigation", { name: "Guest navigation" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Reviews" })).toHaveClass("active");
  expect(screen.getByRole("textbox", { name: "Review title (required)" })).toHaveAttribute("maxLength", "120");
});


it("submits required category ratings with the review", async () => {
  render(<ReviewPage />);
  await screen.findByRole("group", { name: "Overall experience (required)" });
  fireEvent.click(screen.getByRole("radio", { name: "Cleanliness: 4 stars" }));
  fireEvent.click(screen.getByRole("radio", { name: /^5 stars:/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Lovely stay" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Written review (required)" }), { target: { value: "A comfortable apartment." } });
  screen.queryAllByRole("radio", { name: /^[A-Za-z-]+: 4 stars$/ }).forEach(radio => fireEvent.click(radio));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  await waitFor(() => expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ categoryRatings: expect.objectContaining({ cleanliness: 4 }) })));
});


it("requires every category before submitting a new review", async () => {
  render(<ReviewPage />);
  await screen.findByRole("group", { name: "Overall experience (required)" });
  fireEvent.click(screen.getByRole("radio", { name: /^5 stars:/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Review title (required)" }), { target: { value: "Lovely stay" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Written review (required)" }), { target: { value: "A comfortable apartment." } });
  fireEvent.click(screen.getByRole("radio", { name: "Cleanliness: 4 stars" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Please rate every category");
  expect(createReview).not.toHaveBeenCalled();
  expect(screen.getByRole("radio", { name: "Communication: 1 stars" })).toHaveFocus();
});


it("resolves the accommodation title when the reservation only contains a property ID", async () => {
  getGuestBookings.mockResolvedValue([{ ...booking, property_id: "property-42" }]);
  buildPropertySummary.mockResolvedValue({ title: "Comfortable studio", city: "Amsterdam", country: "Netherlands" });
  render(<ReviewPage />);
  expect(await screen.findByRole("heading", { name: "Comfortable studio" })).toBeInTheDocument();
  expect(buildPropertySummary).toHaveBeenCalledWith("property-42");
  expect(screen.getByText("Amsterdam, Netherlands")).toBeInTheDocument();
});


it("shows the property host instead of the reservation host", async () => {
  getGuestBookings.mockResolvedValue([{ ...booking, property_id: "property-42", hostname: "Review Test Host" }]);
  buildPropertySummary.mockResolvedValue({ title: "Comfortable studio", hostName: "Actual property host" });
  render(<ReviewPage />);
  expect(await screen.findByText("Actual property host", { exact: false })).toBeInTheDocument();
  expect(screen.queryByText("Review Test Host", { exact: false })).not.toBeInTheDocument();
});


it("previews category stars on hover without changing the selection or other categories", async () => {
  render(<ReviewPage />);
  const cleanliness = await screen.findByRole("radio", { name: "Cleanliness: 2 stars" });
  fireEvent.click(cleanliness);
  const preview = screen.getByRole("radio", { name: "Cleanliness: 4 stars" });
  const row = preview.parentElement.parentElement;
  fireEvent.mouseEnter(preview.parentElement);
  expect(row.querySelectorAll('[data-filled="true"]')).toHaveLength(4);
  expect(cleanliness).toBeChecked();
  expect(screen.getByRole("radio", { name: "Communication: 4 stars" }).parentElement.parentElement.querySelectorAll('[data-filled="true"]')).toHaveLength(0);
  fireEvent.mouseLeave(row);
  expect(row.querySelectorAll('[data-filled="true"]')).toHaveLength(2);
  expect(cleanliness).toBeChecked();
});

const reservationReviewType = "GUEST_TO_RESERVATION";
const openReservationForm = async () => {
  render(<ReviewPage />);
  fireEvent.click(await screen.findByRole("radio", { name: "Reservation Review" }));
};
const fillReservationForm = () => {
  fireEvent.click(screen.getByRole("radio", { name: "4 stars: Great" }));
  fireEvent.change(screen.getByLabelText(/Your review/), { target: { value: " Clear booking updates. " } });
  ["Booking Experience", "Reservation Communication", "Booking Accuracy"].forEach(label =>
    fireEvent.click(screen.getByRole("radio", { name: `${label}: 4 stars` })));
};

it("submits booking feedback with the configured reservation category keys", async () => {
  publishReview.mockResolvedValueOnce({ status: "PENDING_APPROVAL" });
  await openReservationForm();
  expect(screen.getByRole("radio", { name: "Reservation Review" })).toBeChecked();
  expect(screen.getByRole("region", { name: "Your reservation" })).toHaveTextContent("Booking #reservation-1");
  expect(screen.queryByRole("radio", { name: "Hospitality: 4 stars" })).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: /Review title/ })).not.toBeInTheDocument();
  fillReservationForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Reservation Review" }));
  await screen.findByRole("heading", { name: "Your reservation review is awaiting approval" });
  expect(createReview).toHaveBeenCalledWith(expect.objectContaining({ bookingId: booking.id,
    reviewType: reservationReviewType, rating: 4, title: "Reservation Review", publicReview: "Clear booking updates.",
    categoryRatings: { booking_experience: 4, reservation_communication: 4, booking_accuracy: 4 } }));
  expect(publishReview).toHaveBeenCalledWith("review-1");
});

it.each([409, 500])("handles reservation submission failure %s without discarding input", async status => {
  createReview.mockRejectedValueOnce(Object.assign(new Error("Could not save"), { status }));
  await openReservationForm();
  fillReservationForm();
  fireEvent.click(screen.getByRole("button", { name: "Submit Reservation Review" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
  expect(screen.getByLabelText(/Your review/)).toHaveValue(" Clear booking updates. ");
  const button = screen.getByRole("button", { name: "Submit Reservation Review" });
  if (status === 409) {
    expect(button).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Property Review" })).toBeEnabled();
    fireEvent.submit(button.closest("form"));
    expect(createReview).toHaveBeenCalledTimes(1);
  } else expect(button).toBeEnabled();
  expect(publishReview).not.toHaveBeenCalled();
});

it("clears reservation context when the authenticated guest changes", async () => {
  await openReservationForm();
  Auth.currentUserInfo.mockResolvedValue({ attributes: { sub: "other-guest" } });
  fireEvent(window, new Event("authChanged"));
  await screen.findByRole("heading", { name: "Review unavailable" });
  expect(screen.queryByText(/Booking #reservation-1/)).not.toBeInTheDocument();
});

it("labels reservation history and passes the review type to the authorized edit flow", async () => {
  requestReview.mockImplementation(async (_method, query) => ({
    ok: true, json: async () => query.scope === "written"
      ? [{ id: "review-1", review_type: reservationReviewType, title: "Quick reservation", content: "Clear updates.",
        can_edit: true, edit_expires_at: Date.now() + 60000 }] : [],
  }));
  render(<GuestReviews />);
  expect(await screen.findByText("Reservation Review")).toBeInTheDocument();
  expect(screen.getByText("Clear updates.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit review" }));
  expect(mockNavigate).toHaveBeenCalledWith("/review?reviewId=review-1", { state: { reviewType: reservationReviewType } });
});

it("loads history detail through the existing collection route", async () => {
  const api = jest.requireActual("../services/reviewAPI");
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  try {
    await api.requestReview("GET", { reviewId: "review & 1", view: "history" });
    const [url, request] = global.fetch.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/default/reviews");
    expect(parsed.searchParams.get("reviewId")).toBe("review & 1");
    expect(parsed.searchParams.get("view")).toBe("history");
    expect(request.headers.Authorization).toBe("id-token");
  } finally { global.fetch = originalFetch; }
});
