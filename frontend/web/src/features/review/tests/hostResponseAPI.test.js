import { saveHostResponse, saveHostResponseDraft, generateHostResponseSuggestion, deleteHostResponse, API_REVIEW_BASE } from "../services/reviewAPI";
jest.mock("../../../services/getAccessToken", () => ({ getIdToken: async () => "token" }));
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
test("publishes only response text to the authenticated response endpoint", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => '{"response":{"message":"Thanks"}}' });
  expect(await saveHostResponse("r1", "Thanks")).toEqual({ message: "Thanks" });
  expect(fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/r1/response/publish`, {
    method: "POST", headers: { Authorization: "token", "Content-Type": "application/json" }, body: '{"message":"Thanks"}',
  });
});

test("deletes the selected response with the authenticated ID token", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 204 });
  await deleteHostResponse("review/id");
  expect(fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/review%2Fid/response`, {
    method: "DELETE", headers: { Authorization: "token" },
  });
});
test("surfaces deletion errors", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, text: async () => '{"message":"Access denied"}' });
  await expect(deleteHostResponse("r1")).rejects.toThrow("Access denied");
});
test("generates using only the review ID, tone and authenticated token", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => '{"suggestion":"Thanks"}' });
  const signal = new AbortController().signal;
  expect(await generateHostResponseSuggestion("review/id", "friendly", signal)).toBe("Thanks");
  expect(fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/review%2Fid/response/suggestion`, {
    method: "POST", signal, headers: { Authorization: "token", "Content-Type": "application/json" }, body: '{"tone":"friendly"}',
  });
});
test.each([{}, { suggestion: "" }, { suggestion: "x".repeat(501) }, { suggestion: "<script>" }, { suggestion: "\u0000" }])("rejects malformed suggestions %j", async payload => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(payload) });
  await expect(generateHostResponseSuggestion("r1", "professional")).rejects.toThrow();
});
test("preserves generation error status and saves drafts through the existing endpoint", async () => {
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 429, text: async () => "provider error" })
    .mockResolvedValueOnce({ ok: true, text: async () => '{"response":{"status":"draft","message":"Draft"}}' });
  await expect(generateHostResponseSuggestion("r1", "professional")).rejects.toMatchObject({ status: 429 });
  expect(await saveHostResponseDraft("r1", "Draft")).toEqual({ status: "draft", message: "Draft" });
  expect(fetch.mock.calls[1][0]).toBe(`${API_REVIEW_BASE}/reviews/r1/response`);
});
