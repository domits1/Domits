import React from "react";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import HostResponseForm from "../views/HostResponseForm";
import ReceivedReviews from "../components/ReceivedReviews";
import { LanguageContext } from "../../../context/LanguageContext";
import { generateHostResponseSuggestion, saveHostResponse, saveHostResponseDraft } from "../services/reviewAPI";
jest.mock("../services/reviewAPI", () => ({ generateHostResponseSuggestion: jest.fn(), saveHostResponse: jest.fn(), saveHostResponseDraft: jest.fn(), deleteHostResponse: jest.fn() }));
jest.mock("../../../services/hostPropertyService", () => ({ fetchHostPropertySelectOptions: async () => [] }));
jest.mock("../components/categoryRatings", () => () => null);
const suggestion = "Thank you for sharing your experience.";
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const input = () => screen.getByLabelText("Your response", { selector: "textarea" });
const mount = response => render(<HostResponseForm review={{ id: "r1", response }} />);
beforeEach(() => { jest.resetAllMocks(); generateHostResponseSuggestion.mockResolvedValue(suggestion); });
afterEach(() => jest.useRealTimers());
test("previews, accepts, edits, and explicitly publishes using the existing editor", async () => {
  saveHostResponse.mockResolvedValue({ message: "Edited suggestion", status: "published" });
  mount(); click("Generate AI response");
  expect(await screen.findByText(suggestion)).toBeInTheDocument();
  expect(input()).toHaveValue(""); expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(saveHostResponse).not.toHaveBeenCalled(); expect(saveHostResponseDraft).not.toHaveBeenCalled();
  click("Use this response"); expect(input()).toHaveValue(suggestion); expect(input()).toHaveFocus();
  fireEvent.change(input(), { target: { value: "Edited suggestion" } }); click("Publish response");
  await screen.findByLabelText("Host response");
  expect(saveHostResponse).toHaveBeenCalledWith("r1", "Edited suggestion");
});
test.each(["professional", "friendly", "appreciative", "apologetic"])("sends selected tone %s for the selected review", async tone => {
  mount(); fireEvent.change(screen.getByLabelText("Tone"), { target: { value: tone } }); click("Generate AI response");
  await screen.findByText(suggestion);
  expect(generateHostResponseSuggestion).toHaveBeenCalledWith("r1", tone, expect.any(AbortSignal));
});
test("preserves a saved draft until explicit replacement confirmation; can keep it or discard preview", async () => {
  mount({ status: "draft", message: "My saved draft" }); click("Generate AI response"); await screen.findByText(suggestion);
  expect(input()).toHaveValue("My saved draft"); click("Use this response");
  expect(screen.getByRole("group", { name: "Replace your current response?" })).toHaveTextContent("Replace your current response?");
  expect(screen.getByRole("button", { name: "Keep current response" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("button", { name: "Keep current response" }), { key: "Escape" });
  expect(input()).toHaveFocus(); click("Use this response");
  expect(input()).toHaveValue("My saved draft"); click("Keep current response"); click("Discard");
  expect(input()).toHaveFocus();
  expect(screen.queryByText(suggestion)).not.toBeInTheDocument(); expect(input()).toHaveValue("My saved draft");
  click("Generate AI response"); await screen.findByText(suggestion); click("Use this response"); click("Replace response");
  expect(input()).toHaveValue(suggestion); expect(saveHostResponseDraft).not.toHaveBeenCalled();
});
test("requires confirmation for unsaved manual text entered during generation", async () => {
  let finish; generateHostResponseSuggestion.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  mount(); click("Generate AI response"); fireEvent.change(input(), { target: { value: "Manual text" } });
  await act(async () => finish(suggestion)); click("Use this response");
  expect(input()).toHaveValue("Manual text"); expect(screen.getByRole("group", { name: "Replace your current response?" })).toBeInTheDocument();
});
test("saves accepted text as an ordinary draft without publishing", async () => {
  saveHostResponseDraft.mockResolvedValue({ status: "draft", message: suggestion });
  mount(); click("Generate AI response"); await screen.findByText(suggestion); click("Use this response"); click("Save draft");
  await screen.findByText("Draft saved"); expect(input()).toHaveValue(suggestion);
  expect(saveHostResponseDraft).toHaveBeenCalledWith("r1", suggestion); expect(saveHostResponse).not.toHaveBeenCalled();
});
test("blocks duplicate generation, displays loading, and allows manual publication while AI is pending", async () => {
  let finish; generateHostResponseSuggestion.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  saveHostResponse.mockResolvedValue({ status: "published", message: "Manual" }); mount();
  click("Generate AI response"); expect(screen.getByRole("status")).toHaveTextContent("Generating...");
  click("Generating..."); expect(generateHostResponseSuggestion).toHaveBeenCalledTimes(1);
  fireEvent.change(input(), { target: { value: "Manual" } }); click("Publish response"); await screen.findByLabelText("Host response");
  expect(generateHostResponseSuggestion.mock.calls[0][2].aborted).toBe(true);
  await act(async () => finish(suggestion)); expect(screen.queryByText(suggestion)).not.toBeInTheDocument();
});
test.each([400, 401, 403, 404, 429, 503, 504, 500])("preserves manual text on failure %i and supports retry", async status => {
  generateHostResponseSuggestion.mockRejectedValueOnce({ status }); mount();
  fireEvent.change(input(), { target: { value: "Manual reply" } }); click("Generate AI response");
  await screen.findByRole("alert"); expect(input()).toHaveValue("Manual reply");
  expect(screen.getByRole("button", { name: "Publish response" })).toBeEnabled();
  click("Try again"); await screen.findByText(suggestion); expect(input()).toHaveValue("Manual reply");
});
test("regenerates without changing the existing editor", async () => {
  mount(); click("Generate AI response"); await screen.findByText(suggestion);
  generateHostResponseSuggestion.mockResolvedValue("Another suggestion"); click("Regenerate");
  await screen.findByText("Another suggestion"); expect(input()).toHaveValue("");
});
test("aborts and ignores a late result after switching review IDs, including switching back", async () => {
  let finish; generateHostResponseSuggestion.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = mount({ status: "draft", message: "Saved r1" }); click("Generate AI response");
  view.rerender(<HostResponseForm review={{ id: "r2", response: { status: "draft", message: "Saved r2" } }} />);
  expect(input()).toHaveValue("Saved r2"); expect(generateHostResponseSuggestion.mock.calls[0][2].aborted).toBe(true);
  await act(async () => finish(suggestion)); expect(screen.queryByText(suggestion)).not.toBeInTheDocument();
  view.rerender(<HostResponseForm review={{ id: "r1", response: { status: "draft", message: "Saved r1" } }} />);
  expect(input()).toHaveValue("Saved r1"); expect(screen.queryByText(suggestion)).not.toBeInTheDocument();
});
test("times out generation while leaving the editor available", async () => {
  jest.useFakeTimers(); generateHostResponseSuggestion.mockImplementation(() => new Promise(() => {}));
  mount(); click("Generate AI response"); act(() => jest.advanceTimersByTime(15000));
  expect(screen.getByRole("alert")).toHaveTextContent("Generation timed out"); expect(input()).toBeEnabled();
  expect(generateHostResponseSuggestion.mock.calls[0][2].aborted).toBe(true);
});
test("synchronously invalidates an old account's pending generation on authChanged", async () => {
  let finish; generateHostResponseSuggestion.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  mount(); click("Generate AI response"); fireEvent(window, new Event("authChanged"));
  expect(generateHostResponseSuggestion.mock.calls[0][2].aborted).toBe(true);
  await act(async () => finish(suggestion)); expect(screen.queryByText(suggestion)).not.toBeInTheDocument();
});
test("only shows generation inside the authenticated server-eligible review editor", () => {
  const reviews = [{ id: "r1", title: "Eligible" }, { id: "r2", title: "Ineligible" }];
  const props = { userId: "host", reviews, respondableReviews: { r1: reviews[0] } };
  const view = render(<ReceivedReviews {...props} />);
  const list = screen.getByRole("region", { name: "Received reviews (2)" });
  fireEvent.click(within(list).getByRole("button", { name: "Eligible" })); expect(screen.getByRole("button", { name: "Generate AI response" })).toBeEnabled();
  fireEvent.click(within(list).getByRole("button", { name: "Ineligible" })); expect(screen.queryByRole("button", { name: "Generate AI response" })).not.toBeInTheDocument();
  view.rerender(<ReceivedReviews {...props} userId={null} />);
  fireEvent.click(within(list).getByRole("button", { name: "Eligible" })); expect(screen.queryByRole("button", { name: "Generate AI response" })).not.toBeInTheDocument();
});
test("uses the existing language context and leaves published replies unchanged until Edit", () => {
  render(<LanguageContext.Provider value={{ language: "nl" }}><HostResponseForm review={{ id: "r1", response: { status: "published", message: "Published reply" } }} /></LanguageContext.Provider>);
  expect(screen.queryByRole("button", { name: "Genereer AI-reactie" })).not.toBeInTheDocument();
  click("Edit"); expect(screen.getByRole("button", { name: "Genereer AI-reactie" })).toBeEnabled(); expect(input()).toHaveValue("Published reply");
});
