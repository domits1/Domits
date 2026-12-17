import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PublicReviews from "../components/PublicReviews";
import { getPublicReviews } from "../services/reviewAPI";
jest.mock("../services/reviewAPI", () => ({ getPublicReviews: jest.fn() }));
const empty = { overall_score: null, review_count: 0, matching_count: 0, reviews: [], next_offset: null, next_cursor: null };
beforeEach(() => getPublicReviews.mockReset());

test("preserves the reviews anchor through loading, error, retry and success", async () => {
  getPublicReviews.mockRejectedValueOnce(new Error("Could not load reviews"))
    .mockResolvedValueOnce(empty);
  const { container } = render(<PublicReviews propertyId="p1" />);
  const section = container.querySelector("#listing-reviews");

  expect(section).not.toBeNull();
  expect(section.contains(screen.getByRole("status"))).toBe(true);
  expect(section.contains(await screen.findByRole("alert"))).toBe(true);
  expect(container.querySelector("#listing-reviews")).toBe(section);

  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(section.contains(await screen.findByText("No reviews yet"))).toBe(true);
  expect(container.querySelector("#listing-reviews")).toBe(section);
});
test("shows loading, empty, error and retry states", async () => {
  getPublicReviews.mockRejectedValueOnce(new Error("Could not load reviews"))
    .mockResolvedValueOnce(empty);
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  expect(screen.getByRole("status").textContent).toContain("Loading");
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load reviews");
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("No reviews yet");
});
test("shows all page cards, summary, categories, verified stay and pagination", async () => {
  getPublicReviews.mockResolvedValueOnce({ overall_score: 4.5, review_count: 11, matching_count: 11, next_offset: 10, next_cursor: "page-two",
    reviews: [1, 2, 3].map((id) => ({ id, rating: 4, text: `Stay ${id}`, date: 1000,
      verified: true, categories: [{ key: "comfort", label: "Comfort", rating: 4.5 }] })) })
    .mockResolvedValueOnce({ ...empty, review_count: 11 });
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  await screen.findByText("Stay 3");
  expect(screen.getAllByText("Verified Stay")).toHaveLength(3);
  expect(screen.getAllByText("Comfort: 4.5/5")).toHaveLength(3);
  expect(screen.getByText(/11 reviews/)).toBeTruthy();
  expect(screen.getAllByText(/^Reviewed on/)[0]).toHaveAttribute("dateTime", "1970-01-01T00:00:01.000Z");
  fireEvent.click(screen.getByText("Next reviews"));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ sort: "recent", cursor: "page-two" })));
  await screen.findByText("Previous reviews");
  expect(screen.queryByText("Stay 1")).not.toBeInTheDocument();
  expect(screen.queryByText("Next reviews")).not.toBeInTheDocument();
});
test("distinguishes a public host response and renders its text safely", async () => {
  getPublicReviews.mockResolvedValue({ ...empty, review_count: 1, matching_count: 1, reviews: [{ id: "r1", rating: 4,
    text: "Guest review", date: 1000, response: { message: "<b>Host reply</b>" } }] });
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  const response = await screen.findByLabelText("Host response");
  expect(response).toHaveTextContent("<b>Host reply</b>");
  expect(response.querySelector("b")).toBeNull();
});
test("combines filters, resets the page, keeps filters during pagination, and clears them", async () => {
  getPublicReviews.mockResolvedValue({ ...empty, review_count: 11, matching_count: 11, next_offset: 10, next_cursor: "page-two" });
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  fireEvent.click(await screen.findByText("Next reviews"));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ cursor: "page-two" })));
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "4" })));
  fireEvent.click(await screen.findByText("Next reviews"));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "4", cursor: "page-two" })));
  fireEvent.click(screen.getByText("Clear filters"));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "" })));
  expect(getPublicReviews.mock.calls[getPublicReviews.mock.calls.length - 1][3]).not.toHaveProperty("cursor");
});
test("returns to the previous recent page and keeps offset pagination for rating sorting", async () => {
  getPublicReviews.mockResolvedValue({ ...empty, review_count: 11, matching_count: 11, next_offset: 10, next_cursor: "page-two" });
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  fireEvent.click(await screen.findByText("Next reviews"));
  fireEvent.click(await screen.findByText("Previous reviews"));
  await waitFor(() => expect(getPublicReviews.mock.calls[getPublicReviews.mock.calls.length - 1][3]).not.toHaveProperty("cursor"));
  fireEvent.change(screen.getByLabelText("Sort reviews"), { target: { value: "lowest" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  fireEvent.click(await screen.findByText("Next reviews"));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 10, expect.anything(),
    expect.objectContaining({ sort: "lowest" })));
  expect(getPublicReviews.mock.calls[getPublicReviews.mock.calls.length - 1][3]).not.toHaveProperty("cursor");
});
test("keeps filters visible when there are no matches", async () => {
  getPublicReviews.mockResolvedValue(empty);
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  await screen.findByText("No reviews yet");
  expect(screen.getByLabelText("Minimum rating")).toBeInTheDocument();
  expect(screen.getByText("0 matching reviews")).toBeInTheDocument();
  expect(screen.queryByText("Next reviews")).not.toBeInTheDocument();
});

test.each([0, 1])("keeps the property rating visible with %s matches and removes the verified filter", async (count) => {
  getPublicReviews.mockResolvedValue({ ...empty, overall_score: 4.2, review_count: 23, matching_count: count,
    reviews: count ? [{ id: "five", rating: 5, text: "Excellent", date: 1000, verified: true }] : [] });
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  expect(await screen.findByText("4.2")).toBeInTheDocument();
  expect(screen.getByText(/23 reviews/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "5" })));
  expect(await screen.findByText("4.2")).toBeInTheDocument();
  expect(screen.getByText(/23 reviews/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Verified stays only")).not.toBeInTheDocument();
  expect(getPublicReviews.mock.calls.at(-1)[3]).not.toHaveProperty("verified");
  if (count === 0) expect(screen.getByText("No reviews match your selected filters.")).toBeInTheDocument();
});
test("resets filters when switching properties and ignores the old request", async () => {
  let oldResult;
  getPublicReviews.mockImplementation((propertyId) => propertyId === "p1"
    ? new Promise((resolve) => { oldResult = resolve; }) : Promise.resolve(empty));
  const { rerender } = render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  rerender(<PublicReviews propertyId="p2" />);
  await screen.findByText("0 matching reviews");
  oldResult({ ...empty, review_count: 99 });
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p2", 0, expect.anything(),
    expect.objectContaining({ minRating: "" })));
  expect(screen.queryByText("99 matching reviews")).not.toBeInTheDocument();
});


test("applies draft filters on submit, removes rating chips, and collapses controls", async () => {
  getPublicReviews.mockResolvedValue(empty);
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  await screen.findByText("0 matching reviews");
  const calls = getPublicReviews.mock.calls.length;
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "4" } });
  expect(getPublicReviews).toHaveBeenCalledTimes(calls);
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "4" })));
  fireEvent.click(screen.getByRole("button", { name: "Remove rating filter" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(),
    expect.objectContaining({ minRating: "" })));
  fireEvent.click(screen.getByRole("button", { name: "Collapse review filters" }));
  expect(screen.getByLabelText("Minimum rating")).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  expect(screen.getByLabelText("Minimum rating")).toBeVisible();
});


test.each([
  ["Minimum rating", "5", "Maximum rating", "2", "Minimum rating must not exceed maximum rating."],
  ["From date", "2026-02-01", "To date", "2026-01-01", "From date must be on or before To date."],
])("prevents invalid %s ranges without querying and recovers after correction", async (first, value, second, other, message) => {
  getPublicReviews.mockResolvedValue(empty);
  render(<PublicReviews propertyId="p1" />);
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  await screen.findByText("0 matching reviews");
  const calls = getPublicReviews.mock.calls.length;
  fireEvent.change(screen.getByLabelText(first), { target: { value } });
  fireEvent.change(screen.getByLabelText(second), { target: { value: other } });
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("button", { name: "Apply filters" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Filter guest reviews" }));
  expect(getPublicReviews).toHaveBeenCalledTimes(calls);
  fireEvent.change(screen.getByLabelText(second), { target: { value } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenCalledTimes(calls + 1));
});

test("starts collapsed and preserves applied and draft filters through toggling", async () => {
  getPublicReviews.mockResolvedValue(empty);
  render(<PublicReviews propertyId="p1" />);
  await screen.findByText("No reviews yet");
  const toggle = screen.getByRole("button", { name: "Expand review filters" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByLabelText("Minimum rating")).not.toBeVisible();
  expect(screen.queryByText("Filter guest reviews")).not.toBeInTheDocument();
  expect(screen.getAllByRole("heading", { name: "Guest reviews" })).toHaveLength(1);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() => expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(), expect.objectContaining({ minRating: "4" })));
  fireEvent.change(screen.getByLabelText("Maximum rating"), { target: { value: "5" } });
  const calls = getPublicReviews.mock.calls.length;
  fireEvent.click(toggle);
  expect(screen.getByLabelText("Minimum rating")).not.toBeVisible();
  expect(screen.getByText("0 matching reviews")).toBeVisible();
  expect(screen.getByRole("button", { name: "Remove rating filter" })).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.getByLabelText("Minimum rating")).toHaveValue("4");
  expect(screen.getByLabelText("Maximum rating")).toHaveValue("5");
  expect(screen.getByRole("button", { name: "Remove rating filter" })).toBeVisible();
  expect(getPublicReviews).toHaveBeenCalledTimes(calls);
});

test("toggles review filters using Enter and Space from the keyboard", async () => {
  getPublicReviews.mockResolvedValue(empty);
  const user = userEvent.setup();
  render(<PublicReviews propertyId="p1" />);
  await screen.findByText("No reviews yet");
  await user.tab();
  const toggle = screen.getByRole("button", { name: "Expand review filters" });
  expect(toggle).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByLabelText("Minimum rating")).toBeVisible();
  await user.keyboard(" ");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByLabelText("Minimum rating")).not.toBeVisible();
});

test("shows the filtered empty state and allows clearing chips while controls are collapsed", async () => {
  getPublicReviews.mockResolvedValue(empty);
  render(<PublicReviews propertyId="p1" />);
  await screen.findByText("No reviews yet");
  expect(screen.queryByText("No reviews match your selected filters.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Expand review filters" }));
  fireEvent.change(screen.getByLabelText("Minimum rating"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  await screen.findByText("No reviews match your selected filters.");
  fireEvent.click(screen.getByRole("button", { name: "Collapse review filters" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove rating filter" }));
  await screen.findByText("No reviews yet");
  expect(screen.getByLabelText("Minimum rating")).not.toBeVisible();
  expect(screen.queryByRole("button", { name: "Remove rating filter" })).not.toBeInTheDocument();
  expect(getPublicReviews).toHaveBeenLastCalledWith("p1", 0, expect.anything(), expect.objectContaining({ minRating: "" }));
});
