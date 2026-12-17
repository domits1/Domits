import { saveHostResponse, deleteHostResponse, requestReview, API_REVIEW_BASE } from "../services/reviewAPI";
jest.mock("../../../services/getAccessToken", () => ({ getIdToken: async () => "token" }));
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

test("shared transport preserves review history queries and JSON requests", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  await requestReview("GET", { reviewId: "review/id", view: "history" });
  expect(fetch).toHaveBeenLastCalledWith(`${API_REVIEW_BASE}/reviews?view=history&reviewId=review%2Fid`, {
    method: "GET", headers: { Authorization: "token" },
  });
  await requestReview("PATCH", { reviewId: "review/id" }, { rating: 5 });
  expect(fetch).toHaveBeenLastCalledWith(`${API_REVIEW_BASE}/reviews/review%2Fid`, {
    method: "PATCH", headers: { Authorization: "token", "Content-Type": "application/json" },
    body: JSON.stringify({ rating: 5 }),
  });
});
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

test.each([
  ["draft", "POST", ""], ["edit", "PATCH", ""], ["publish", "POST", "/publish"],
])("sends authenticated %s requests", async (action, method, suffix) => {
  const originalFetch = global.fetch;
  const response = { id: "d1", message: "Thanks", status: action === "publish" ? "published" : "draft" };
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify({ response }) });
  try {
    await expect(saveHostResponse("review & one", "Thanks", action)).resolves.toEqual(response);
    expect(global.fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/review%20%26%20one/response${suffix}`, {
      method, headers: { Authorization: "token", "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Thanks" }),
    });
  } finally { global.fetch = originalFetch; }
});


test("sends the response version with a draft save", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, text: async () => '{"response":{"status":"draft"}}' });
  await saveHostResponse("r1", "Private", "draft", 100);
  expect(fetch).toHaveBeenCalledWith(`${API_REVIEW_BASE}/reviews/r1/response`, expect.objectContaining({
    method: "POST", body: JSON.stringify({ message: "Private", expectedUpdatedAt: 100 }),
  }));
});
