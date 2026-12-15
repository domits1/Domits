import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import HostResponseForm from "../views/HostResponseForm";
import { saveHostResponse, deleteHostResponse } from "../services/reviewAPI";
jest.mock("../services/reviewAPI", () => ({ saveHostResponse: jest.fn(), deleteHostResponse: jest.fn() }));
beforeEach(() => jest.clearAllMocks());

test("blocks repeated deletion and saving while pending, then permits retry after failure", async () => {
  let rejectDelete;
  deleteHostResponse.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectDelete = reject; }));
  render(<HostResponseForm review={{ id: "r1", response: { status: "published", message: "Original" } }} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete Response" }));
  const confirm = screen.getByRole("button", { name: "Confirm delete" });
  const form = confirm.closest("form");
  act(() => {
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.submit(form);
  });
  expect(deleteHostResponse).toHaveBeenCalledTimes(1);
  expect(saveHostResponse).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();
  await act(async () => rejectDelete(new Error("Try again")));
  expect(screen.getByRole("alert")).toHaveTextContent("Try again");
  expect(screen.getByLabelText("Host response")).toHaveTextContent("Original");
  deleteHostResponse.mockResolvedValueOnce(undefined);
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  expect(await screen.findByRole("textbox")).toHaveValue("");
  expect(deleteHostResponse).toHaveBeenCalledTimes(2);
});
test("disables actions for a new empty response", () => {
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Delete Response" })).toBeDisabled();
  expect(saveHostResponse).not.toHaveBeenCalled();
});
test("publishes and renders markup as literal text", async () => {
  saveHostResponse.mockResolvedValue({ status: "published", message: "<b>Thanks</b>" });
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.change(screen.getByLabelText("Your response", { selector: "textarea" }), { target: { value: "<b>Thanks</b>" } });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  const reply = await screen.findByLabelText("Host response");
  expect(reply).toHaveTextContent("<b>Thanks</b>"); expect(reply.querySelector("b")).toBeNull();
  expect(saveHostResponse).toHaveBeenCalledWith("r1", "<b>Thanks</b>", "publish", null);
});
test("preserves response text after authorization or server failure", async () => {
  saveHostResponse.mockRejectedValue(new Error("Access denied"));
  render(<HostResponseForm review={{ id: "r1", response: { message: "Old reply" } }} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Your response", { selector: "textarea" }), { target: { value: "Updated" } });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Access denied");
  expect(screen.getByLabelText("Your response", { selector: "textarea" })).toHaveValue("Updated");
});

test("confirms deletion and resets the editor after success", async () => {
  deleteHostResponse.mockResolvedValue(undefined);
  const onResponseChange = jest.fn();
  render(<HostResponseForm review={{ id: "r1", response: { status: "published", message: "Original" } }} onResponseChange={onResponseChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete Response" }));
  expect(deleteHostResponse).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  expect(await screen.findByRole("textbox")).toHaveValue("");
  expect(deleteHostResponse).toHaveBeenCalledWith("r1");
  expect(onResponseChange).toHaveBeenCalledWith(null);
});
test("retains the published reply when deletion fails", async () => {
  deleteHostResponse.mockRejectedValue(new Error("Access denied"));
  render(<HostResponseForm review={{ id: "r1", response: { status: "published", message: "Original" } }} />);
  fireEvent.click(screen.getByRole("button", { name: "Delete Response" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Access denied");
  expect(screen.getByLabelText("Host response")).toHaveTextContent("Original");
});
test("cancel restores the original published text without saving", () => {
  render(<HostResponseForm review={{ id: "r1", response: { status: "published", message: "Original" } }} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Changed" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByLabelText("Host response")).toHaveTextContent("Original");
  expect(saveHostResponse).not.toHaveBeenCalled();
});

test("only enables publishing changed, valid text for a published response", () => {
  render(<HostResponseForm review={{ id: "r1", response: { status: "published", message: "Original" } }} />);
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Delete Response" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
  const textbox = screen.getByRole("textbox");
  for (const value of ["Original", " Original ", " ", "bad\u0000text"]) {
    fireEvent.change(textbox, { target: { value } });
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  }
  fireEvent.change(textbox, { target: { value: "Updated reply" } });
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
});
test.each([0, 8, 11, 12, 14, 31, 127])("blocks publishing text containing control code %i", (code) => {
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: `bad${String.fromCharCode(code)}text` } });
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
});
test.each([9, 10, 13])("allows publishing text containing whitespace control code %i", (code) => {
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: `good${String.fromCharCode(code)}text` } });
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
});
test("allows an unchanged saved draft to be published", () => {
  render(<HostResponseForm review={{ id: "r1", response: { status: "draft", message: "Draft reply" } }} />);
  expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Edit" })).toBeDisabled();
});
test("disables all actions while publishing", async () => {
  let finish;
  saveHostResponse.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Thanks" } });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  await act(async () => finish({ status: "published", message: "Thanks" }));
  expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
});

test("saves, edits and publishes a private draft", async () => {
  const onResponseChange = jest.fn();
  saveHostResponse.mockResolvedValueOnce({ id: "d1", status: "draft", message: "Private reply", updatedAt: 100 });
  render(<HostResponseForm review={{ id: "r1" }} onResponseChange={onResponseChange} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Private reply" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
  expect(await screen.findByRole("status")).toHaveTextContent("not publicly visible");
  expect(saveHostResponse).toHaveBeenLastCalledWith("r1", "Private reply", "draft", null);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Updated reply" } });
  saveHostResponse.mockResolvedValueOnce({ id: "d1", status: "draft", message: "Updated reply" });
  fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
  await screen.findByLabelText("Host response");
  expect(saveHostResponse).toHaveBeenLastCalledWith("r1", "Updated reply", "draft", 100);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  saveHostResponse.mockResolvedValueOnce({ id: "d1", status: "published", message: "Updated reply" });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  expect(await screen.findByText("Published")).toBeInTheDocument();
  expect(onResponseChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "published" }));
});


test.each(["draft", "published"])("replaces the %s success notice when deleting a response", async (status) => {
  saveHostResponse.mockResolvedValueOnce({ id: "response-1", status, message: "Thanks" });
  let finishDelete;
  deleteHostResponse.mockImplementationOnce(() => new Promise(resolve => { finishDelete = resolve; }));
  render(<HostResponseForm review={{ id: "r1" }} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Thanks" } });
  fireEvent.click(screen.getByRole("button", { name: status === "draft" ? "Save Draft" : "Publish" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    status === "draft" ? "Draft saved." : "Response published."
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete Response" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  await act(async () => finishDelete());
  expect(screen.getByRole("status")).toHaveTextContent("Response deleted.");
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(screen.queryByText(/Draft saved|Response published/)).not.toBeInTheDocument();
});


test("keeps stale draft changes private and shows the reload error", async () => {
  saveHostResponse.mockRejectedValueOnce(new Error("Response changed. Reload the review before saving."));
  render(<HostResponseForm review={{ id: "r1", response: { status: "draft", message: "Old", updatedAt: 100 } }} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Private change" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));
  expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Publishing..." })).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("Reload the review");
  expect(screen.getByRole("textbox")).toHaveValue("Private change");
  expect(saveHostResponse).toHaveBeenCalledWith("r1", "Private change", "draft", 100);
});
