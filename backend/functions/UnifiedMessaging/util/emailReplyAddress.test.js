import { createReplyAddress, readReplyThreadId } from "./emailReplyAddress.js";

const THREAD_ID = "3f2b8c1e-9d47-4a60-8b15-c0de12345678";
const OTHER_THREAD_ID = "aaaaaaaa-9d47-4a60-8b15-c0de12345678";
const config = { secret: "test-secret", domain: "reply.example.com" };
const address = createReplyAddress(THREAD_ID, config);
const read = (value, patch = {}) => readReplyThreadId(value, { ...config, ...patch });

describe("email reply address", () => {
  test("leads back to the conversation it was made for", () => {
    expect(address).toMatch(/^[0-9a-f]{32}-[0-9a-f]{24}@reply\.example\.com$/);
    expect(read(address)).toBe(THREAD_ID);
  });

  test("fits in the 64 characters that an email address allows before the @", () => {
    expect(address.split("@")[0].length).toBeLessThanOrEqual(64);
  });

  test("ignores spaces around the configured domain", () => {
    const spaced = { ...config, domain: " reply.example.com " };

    expect(createReplyAddress(THREAD_ID, spaced)).toBe(address);
    expect(read(address, spaced)).toBe(THREAD_ID);
  });

  test("still works when a mail server changes the capitals", () => {
    expect(read(address.toUpperCase())).toBe(THREAD_ID);
  });

  test("does not accept the signature of one conversation for another", () => {
    const signature = address.split("@")[0].split("-")[1];
    const forged = `${OTHER_THREAD_ID.replaceAll("-", "")}-${signature}@reply.example.com`;

    expect(read(forged)).toBeNull();
  });

  test.each([
    ["another secret", address, { secret: "other-secret" }],
    ["another domain", address.replace("reply.example.com", "evil.example.com"), {}],
    ["a domain that only ends the same", address.replace("@", "@x."), {}],
    ["no signature", `${THREAD_ID.replaceAll("-", "")}@reply.example.com`, {}],
    ["a short signature", address.replace(/.@/, "@"), {}],
    ["a normal address", "info@reply.example.com", {}],
    ["nothing", undefined, {}],
    ["a missing secret", address, { secret: "" }],
  ])("reads no conversation from an address with %s", (_label, value, patch) => {
    expect(read(value, patch)).toBeNull();
  });

  test.each([
    ["the secret is missing", THREAD_ID, { ...config, secret: "" }],
    ["the domain is missing", THREAD_ID, { ...config, domain: "" }],
    ["the thread id is not a UUID", "thread-1", config],
  ])("makes no address when %s", (_label, threadId, options) => {
    expect(() => createReplyAddress(threadId, options)).toThrow("EMAIL_REPLY_ADDRESS");
  });
});
