import { translateHostResponse, saveHostResponse, saveHostResponseDraft, generateHostResponseSuggestion, deleteHostResponse, API_REVIEW_BASE } from "../services/reviewAPI";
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

test("translates through the authenticated endpoint with the selected review and language", async () => {
  const result = { translatedText: "Gracias", sourceLanguage: "en", targetLanguage: "es" };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(result) });
  const signal = new AbortController().signal;
  expect(await translateHostResponse("review/id", "Thanks", "es", signal)).toEqual(result);
  expect(fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/review%2Fid/response/translation`, {
    method: "POST", signal, headers: { Authorization: "token", "Content-Type": "application/json" }, body: JSON.stringify({ text: "Thanks", targetLanguage: "es" }),
  });
});
test.each([{ ok: false }, { ok: true, translatedText: "" }, { ok: true, translatedText: "<script>" }])("rejects failed or invalid translations", async ({ ok, translatedText }) => {
  global.fetch = jest.fn().mockResolvedValue({ ok, text: async () => JSON.stringify({ translatedText, sourceLanguage: "en", targetLanguage: "es" }) });
  await expect(translateHostResponse("r1", "Thanks", "es")).rejects.toThrow();
});
