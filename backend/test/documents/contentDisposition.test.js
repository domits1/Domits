import { contentDispositionOf } from "../../functions/documents/util/http/contentDisposition.js";

describe("contentDispositionOf", () => {
  it("names a plain file in both forms", () => {
    expect(contentDispositionOf("inline", "lease.pdf")).toBe(
      `inline; filename="lease.pdf"; filename*=UTF-8''lease.pdf`
    );
  });

  it("keeps spaces in the fallback and percent-encodes them in the UTF-8 name", () => {
    expect(contentDispositionOf("attachment", "Lease 2026.pdf")).toBe(
      `attachment; filename="Lease 2026.pdf"; filename*=UTF-8''Lease%202026.pdf`
    );
  });

  it("replaces a quote in the fallback, so the header cannot be broken out of", () => {
    expect(contentDispositionOf("inline", `Villa "Kalimaya".pdf`)).toBe(
      `inline; filename="Villa _Kalimaya_.pdf"; filename*=UTF-8''Villa%20%22Kalimaya%22.pdf`
    );
  });

  it("replaces a backslash in the fallback", () => {
    expect(contentDispositionOf("inline", "a\\b.pdf")).toBe(`inline; filename="a_b.pdf"; filename*=UTF-8''a%5Cb.pdf`);
  });

  it("replaces each non-ASCII character with one underscore and encodes it as UTF-8", () => {
    expect(contentDispositionOf("inline", "Überdracht – 🏠.pdf")).toBe(
      `inline; filename="_berdracht _ _.pdf"; filename*=UTF-8''%C3%9Cberdracht%20%E2%80%93%20%F0%9F%8F%A0.pdf`
    );
  });

  it("encodes the characters that RFC 5987 does not allow bare", () => {
    expect(contentDispositionOf("attachment", "it's (final)*.txt")).toBe(
      `attachment; filename="it's (final)*.txt"; filename*=UTF-8''it%27s%20%28final%29%2A.txt`
    );
  });
});
