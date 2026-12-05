import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import HostResponseForm from "../views/HostResponseForm";
import { translateHostResponse, saveHostResponse, saveHostResponseDraft, generateHostResponseSuggestion } from "../services/reviewAPI";
jest.mock("../services/reviewAPI", () => ({ translateHostResponse: jest.fn(), saveHostResponse: jest.fn(), saveHostResponseDraft: jest.fn(), generateHostResponseSuggestion: jest.fn(), deleteHostResponse: jest.fn() }));
const result = { translatedText: "Gracias", sourceLanguage: "en", targetLanguage: "es" };
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const editor = () => screen.getByLabelText("Your response", { selector: "textarea" });
const mount = (response = { status: "draft", message: "Thank you" }) => render(<HostResponseForm review={{ id: "r1", response }} />);
beforeEach(() => { jest.resetAllMocks(); translateHostResponse.mockResolvedValue(result); });
test("translation is available only in the editable workflow with valid content", () => {
  mount({ status: "published", message: "Thank you" }); expect(screen.queryByRole("button", { name: "Translate Response" })).not.toBeInTheDocument();
  click("Edit"); fireEvent.change(editor(), { target: { value: " " } }); expect(screen.getByRole("button", { name: "Translate Response" })).toBeDisabled();
});
test("selects supported languages, edits, accepts and restores without saving", async () => {
  mount(); expect(screen.getByLabelText("Target language:").options).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Target language:"), { target: { value: "en" } }); translateHostResponse.mockResolvedValue({ ...result, targetLanguage: "en" });
  click("Translate Response"); const preview = await screen.findByLabelText("Edit translation");
  expect(translateHostResponse).toHaveBeenCalledWith("r1", "Thank you", "en", expect.any(AbortSignal)); expect(editor()).toHaveValue("Thank you");
  fireEvent.change(preview, { target: { value: "Edited" } }); click("Use Translation"); expect(editor()).toHaveValue("Edited");
  expect(saveHostResponse).not.toHaveBeenCalled(); expect(saveHostResponseDraft).not.toHaveBeenCalled(); click("Return to original response"); expect(editor()).toHaveValue("Thank you");
});
test("discards and explicitly saves and publishes accepted content", async () => {
  mount(); click("Translate Response"); await screen.findByLabelText("Edit translation"); click("Discard"); expect(editor()).toHaveValue("Thank you");
  click("Translate Response"); await screen.findByLabelText("Edit translation"); click("Use Translation");
  saveHostResponseDraft.mockResolvedValue({ status: "draft", message: "Gracias" }); click("Save draft"); await screen.findByText("Draft saved"); expect(saveHostResponse).not.toHaveBeenCalled();
  expect(saveHostResponseDraft).toHaveBeenCalledWith("r1", "Gracias"); saveHostResponse.mockResolvedValue({ status: "published", message: "Gracias" }); click("Publish response"); await screen.findByLabelText("Host response"); expect(saveHostResponse).toHaveBeenCalledWith("r1", "Gracias");
});
test("prevents duplicates and ignores late results after switching reviews", async () => {
  let finish; translateHostResponse.mockImplementation(() => new Promise(resolve => { finish = resolve; })); const view = mount(); click("Translate Response"); click("Translating..."); expect(translateHostResponse).toHaveBeenCalledTimes(1);
  view.rerender(<HostResponseForm review={{ id: "r2", response: { status: "draft", message: "Other" } }} />);
  expect(translateHostResponse.mock.calls[0][3].aborted).toBe(true); await act(async () => finish(result)); expect(editor()).toHaveValue("Other"); expect(screen.queryByLabelText("Edit translation")).not.toBeInTheDocument();
});
test("preserves manual text on failure and retries", async () => {
  translateHostResponse.mockRejectedValueOnce(new Error()); mount(); click("Translate Response"); expect(await screen.findByRole("alert")).toHaveTextContent("Could not translate"); expect(editor()).toHaveValue("Thank you"); click("Try again"); await screen.findByLabelText("Edit translation");
});
test("translates accepted AI text without generating again", async () => {
  generateHostResponseSuggestion.mockResolvedValue("AI suggestion"); mount(null); click("Generate AI response"); await screen.findByText("AI suggestion"); click("Use this response"); click("Translate Response"); await screen.findByLabelText("Edit translation"); expect(translateHostResponse).toHaveBeenCalledWith("r1", "AI suggestion", "es", expect.any(AbortSignal)); expect(generateHostResponseSuggestion).toHaveBeenCalledTimes(1);
});
test("ignores results when manual content changes", async () => {
  let finish; translateHostResponse.mockImplementation(() => new Promise(resolve => { finish = resolve; })); mount(); click("Translate Response"); fireEvent.change(editor(), { target: { value: "New text" } }); await act(async () => finish(result)); expect(editor()).toHaveValue("New text"); expect(screen.queryByLabelText("Edit translation")).not.toBeInTheDocument();
});
