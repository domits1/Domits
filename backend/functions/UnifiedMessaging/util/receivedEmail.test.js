import { parseReceivedEmail } from "./receivedEmail.js";

const RECEIVED_AT = "2026-12-15T12:00:00.000Z";
const record = (patch = {}) => ({
  mail: { messageId: "ses-1", source: "sam@example.com", ...patch.mail },
  receipt: {
    timestamp: RECEIVED_AT,
    recipients: ["abc@reply.example.com"],
    spamVerdict: { status: "PASS" },
    virusVerdict: { status: "PASS" },
    dmarcVerdict: { status: "GRAY" },
    spfVerdict: { status: "PASS" },
    dkimVerdict: { status: "FAIL" },
    ...patch.receipt,
  },
});
const raw = (headers, body) => ["To: team@example.com", "Subject: Re: New message", ...headers, "", body].join("\r\n");
const fromSam = "From: Sam <sam@example.com>";
const plain = "Content-Type: text/plain; charset=utf-8";

describe("parseReceivedEmail", () => {
  test("reads what the conversation needs", async () => {
    const email = await parseReceivedEmail(record(), raw([fromSam, plain], "Thanks, até logo!"));

    expect(email).toEqual({
      id: "ses-1",
      from: "sam@example.com",
      to: ["abc@reply.example.com"],
      text: "Thanks, até logo!\n",
      attachmentNames: [],
      isAutomatic: false,
      returnPath: "sam@example.com",
      verdicts: { spam: "PASS", virus: "PASS", dmarc: "GRAY", spf: "PASS", dkim: "FAIL" },
      receivedAt: Date.parse(RECEIVED_AT),
    });
  });

  test("makes text of an email that only has HTML", async () => {
    const html = "<style>p{color:red}</style><p>Thanks &amp; bye!</p><div>See you<br>at 5 &lt; 6&nbsp;pm</div>";

    const { text } = await parseReceivedEmail(record(), raw([fromSam, "Content-Type: text/html; charset=utf-8"], html));

    expect(text).toBe("Thanks & bye!\nSee you\nat 5 < 6 pm");
  });

  test("stays fast with a very long email of broken HTML", async () => {
    const start = performance.now();

    await parseReceivedEmail(record(), raw([fromSam, "Content-Type: text/html"], "<style>".repeat(300_000)));

    expect(performance.now() - start).toBeLessThan(3000);
  });

  const part = (headers, boundary = "b") => [`--${boundary}`, ...headers, "", "eA=="].join("\r\n");

  test("names the attachments, but not the images inside the text", async () => {
    const body = [
      ["--b", plain, "", "See the photo"].join("\r\n"),
      part(["Content-Type: image/png", 'Content-Disposition: attachment; filename="photo.png"']),
      ["--b", 'Content-Type: multipart/related; boundary="r"', ""].join("\r\n"),
      ["--r", "Content-Type: text/html", "", '<p>Bye</p><img src="cid:logo">'].join("\r\n"),
      part(["Content-Type: image/png", 'Content-Disposition: inline; filename="logo.png"', "Content-ID: <logo>"], "r"),
      "--r--",
      part(["Content-Type: application/pdf", "Content-Disposition: attachment"]),
      "--b--",
    ].join("\r\n");

    const email = await parseReceivedEmail(
      record(),
      raw([fromSam, 'Content-Type: multipart/mixed; boundary="b"'], body)
    );

    expect(email.attachmentNames).toEqual(["photo.png", "file"]);
  });

  test("names a photo from an iPhone, which is sent as inline next to the text", async () => {
    const body = [
      ["--b", plain, "", ""].join("\r\n"),
      part(["Content-Type: image/jpeg", "Content-Disposition: inline; filename=IMG_1.jpeg", "Content-Id: <photo>"]),
      "--b--",
    ].join("\r\n");

    const email = await parseReceivedEmail(record(), raw([fromSam, "Content-Type: multipart/mixed; boundary=b"], body));

    expect(email.attachmentNames).toEqual(["IMG_1.jpeg"]);
  });

  test("knows no sender when there are two, because only one of them was checked", async () => {
    const email = await parseReceivedEmail(record(), raw([fromSam, "From: kim@example.com", plain], "Hi"));

    expect(email.from).toBeNull();
  });

  test.each([
    ["an out of office answer", ["Auto-Submitted: auto-replied"], {}, true],
    ["a bulk email", ["Precedence: bulk"], {}, true],
    ["an email that could not be delivered", [], { mail: { source: "<>" } }, true],
    ["an email that says it is not automatic", ["Auto-Submitted: no"], {}, false],
  ])("recognises %s", async (_label, headers, patch, isAutomatic) => {
    const email = await parseReceivedEmail(record(patch), raw([fromSam, plain, ...headers], "Hi"));

    expect(email.isAutomatic).toBe(isAutomatic);
  });
});
