import { buildReviewInvitationEmail, httpsUrl } from "../../functions/ReviewSystem/business/service/reviewInvitationEmail.js";

const input = { booking: { id: "booking & one", guestname: "Puok", arrivaldate: Date.UTC(2026, 9, 18),
  departuredate: Date.UTC(2026, 9, 20) }, propertyTitle: "Amsterdam Apartment", city: "Amsterdam",
  frontendUrl: "https://domits.com", logoUrl: "https://assets.example.com/logo.png",
  propertyImageUrl: "https://assets.example.com/property.jpg" };

test("renders the branded invitation and a matching plain-text review link", () => {
  const email = buildReviewInvitationEmail(input);
  expect(email.subject).toBe("How was your stay?");
  for (const value of ["Hi Puok,", "Amsterdam Apartment", "18 Oct 2026 – 20 Oct 2026",
    "Share your experience", "Your opinion makes a difference", "The Domits Team"]) {
    expect(email.html).toContain(value);
  }
  const link = "https://domits.com/review?bookingId=booking+%26+one";
  expect(email.html).toContain(link);
  expect(email.text).toContain(link);
  expect(email.html).toContain('role="presentation"');
});

test("escapes guest and property data in HTML without changing plain text", () => {
  const email = buildReviewInvitationEmail({ ...input, guestName: '<img src=x onerror="alert(1)">',
    propertyTitle: "A & B's <Loft>", city: "<script>bad()</script>" });
  expect(email.html).not.toContain("<script>");
  expect(email.html).not.toContain('<img src=x');
  expect(email.html).toContain("A &amp; B&#39;s &lt;Loft&gt;");
  expect(email.text).toContain("A & B's <Loft>");
});

test("omits missing details and unsafe image URLs", () => {
  const email = buildReviewInvitationEmail({ booking: { id: "b1", arrivaldate: "invalid" },
    frontendUrl: "https://domits.com", logoUrl: "javascript:alert(1)", propertyImageUrl: "http://example.com/photo" });
  expect(email.html).toContain("Hi there,");
  expect(email.html).toContain("your accommodation");
  expect(email.html).not.toContain("<img");
  expect(email.html).not.toMatch(/undefined|Invalid Date|NaN/);
});

const originalNodeEnv = process.env.NODE_ENV;
const originalLocalFlag = process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
beforeEach(() => {
  process.env.NODE_ENV = "test";
  delete process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
});
afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
  if (originalLocalFlag === undefined) delete process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
  else process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = originalLocalFlag;
});

test.each(["http://example.com", "http://localhost:3000", "javascript:alert(1)", undefined,
  "https://user:password@example.com", "https://user@example.com", "https://:password@example.com"])(
  "rejects non-HTTPS or credential-bearing frontend URL %s by default", frontendUrl => {
    expect(httpsUrl(frontendUrl)).toBeNull();
    expect(() => buildReviewInvitationEmail({ ...input, frontendUrl })).toThrow("HTTPS");
  });

test.each(["test", "production", "development"])("requires both development mode and an explicit flag: %s", mode => {
  process.env.NODE_ENV = mode;
  if (mode !== "development") process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = "true";
  expect(() => buildReviewInvitationEmail({ ...input, frontendUrl: "http://localhost:3000" })).toThrow("HTTPS");
  const email = buildReviewInvitationEmail({ ...input, logoUrl: "http://localhost:3000/logo.png",
    propertyImageUrl: "http://localhost:3000/photo.jpg" });
  expect(email.html).not.toContain("<img");
});

test("allows local frontend and assets only with explicit development opt-in", () => {
  process.env.NODE_ENV = "development";
  process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = "true";
  const email = buildReviewInvitationEmail({ ...input, frontendUrl: "http://localhost:3000",
    logoUrl: "http://localhost:3000/logo.png", propertyImageUrl: "http://localhost:3000/photo.jpg" });
  expect(email.text).toContain("http://localhost:3000/review?bookingId=booking+%26+one");
  expect(email.html).toContain("http://localhost:3000/logo.png");
  expect(email.html).toContain("http://localhost:3000/photo.jpg");
  expect(httpsUrl("http://localhost:3000")).toBeNull();
});

test.each(["http://example.com", "http://localhost.example.com", "http://user:password@localhost:3000",
  "https://user:password@example.com"])("development opt-in still rejects unsafe URLs: %s", url => {
  process.env.NODE_ENV = "development";
  process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = "true";
  expect(() => buildReviewInvitationEmail({ ...input, frontendUrl: url })).toThrow("HTTPS");
  const email = buildReviewInvitationEmail({ ...input, logoUrl: url, propertyImageUrl: url });
  expect(email.html).not.toContain("<img");
});
