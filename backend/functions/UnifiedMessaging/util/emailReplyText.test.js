import { ANSWER_ABOVE_LINE, readNewText } from "./emailReplyText.js";

const ours = [ANSWER_ABOVE_LINE, "", "Your host sent you a message:", "", "Check-in is from 15:00."];
const quoted = ours.map((line) => `> ${line}`.trimEnd()).join("\n");

describe("readNewText", () => {
  test.each([
    ["Gmail", `Thanks!\n\nOn Tue, 15 Dec 2026 at 10:00, Domits <info@example.com> wrote:\n\n${quoted}`],
    ["Gmail in Dutch", `Thanks!\n\nOp di 15 dec 2026 om 10:00 schreef Domits <info@example.com>:\n\n${quoted}`],
    [
      "a sender line over two lines",
      `Thanks!\n\nOn Tue, 15 Dec 2026 at 10:00, Domits\n<info@example.com> wrote:\n\n${quoted}`,
    ],
    ["Apple Mail", `Thanks!\n\n> On 15 Dec 2026, at 10:00, info@example.com wrote:\n> \n${quoted}`],
    [
      "Outlook",
      `Thanks!\n\n________________________________\nFrom: Domits <info@example.com>\nSent: Tuesday\nSubject: New message\n\n${ours.join("\n")}`,
    ],
    ["Windows line endings", `Thanks!\r\n\r\n${quoted.replaceAll("\n", "\r\n")}`],
    ["an answer without the earlier email", "Thanks!\n"],
  ])("keeps only the new text from %s", (_label, text) => {
    expect(readNewText(text)).toBe("Thanks!");
  });

  test("keeps the paragraphs and an email address that the guest wrote", () => {
    const answer = "We arrive at 16:00.\n\nMy other address is sam@example.com";

    expect(readNewText(`${answer}\n\n${quoted}`)).toBe(answer);
  });

  test("finds an answer that is written below the earlier email", () => {
    expect(readNewText(`On Tue, Domits <info@example.com> wrote:\n\n${quoted}\n\nThanks!`)).toBe("Thanks!");
  });

  test.each([undefined, null, "", "  \n ", quoted, ours.join("\n")])(
    "gives nothing when there is no answer",
    (text) => {
      expect(readNewText(text)).toBe("");
    }
  );
});
