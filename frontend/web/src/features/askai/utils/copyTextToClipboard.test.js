import { copyTextToClipboard } from "./copyTextToClipboard";

const setClipboard = (clipboard) =>
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });

afterEach(() => setClipboard(undefined));

describe("copyTextToClipboard", () => {
  test("writes the text and returns true", async () => {
    const writeText = jest.fn().mockResolvedValue();
    setClipboard({ writeText });

    await expect(copyTextToClipboard("hello")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  test("returns false when navigator.clipboard is missing", async () => {
    setClipboard(undefined);

    await expect(copyTextToClipboard("hello")).resolves.toBe(false);
  });

  test("returns false when the browser denies the write", async () => {
    setClipboard({ writeText: jest.fn().mockRejectedValue(new Error("denied")) });

    await expect(copyTextToClipboard("hello")).resolves.toBe(false);
  });
});
