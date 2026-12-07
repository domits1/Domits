import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AskAiFooterRow from "./AskAiFooterRow";
import { ASK_AI_PROVIDERS } from "../constants/askAiProviders";
import { ASK_AI_LOGOS } from "../constants/askAiLogos";
import { buildAskAiUrl } from "../utils/buildAskAiUrl";
import { buildDomitsPrompt } from "../utils/buildDomitsPrompt";
import en from "../../../content/en.json";
import nl from "../../../content/nl.json";
import de from "../../../content/de.json";
import es from "../../../content/es.json";

const LABELS = { en, nl, de, es };
const labelsFor = (language) => LABELS[language].component.footer.askAi;
const ariaLabelFor = (provider, language = "en") => labelsFor(language).ariaLabel.replace("{name}", provider.name);
const getLink = (provider, language = "en") => screen.getByRole("link", { name: ariaLabelFor(provider, language) });
const providerById = (id) => ASK_AI_PROVIDERS.find((provider) => provider.id === id);

const renderRow = (language = "en") => render(<AskAiFooterRow language={language} labels={labelsFor(language)} />);

const setClipboard = (clipboard) =>
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });

let writeText;

beforeEach(() => {
  writeText = jest.fn().mockResolvedValue();
  setClipboard({ writeText });
});

afterEach(() => setClipboard(undefined));

describe("AskAiFooterRow", () => {
  test("shows the heading, the paste hint and one link per provider", () => {
    renderRow();

    expect(screen.getByRole("heading", { name: "Ask AI about Domits" })).toBeInTheDocument();
    expect(screen.getByText(labelsFor("en").pasteHint)).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(6);
  });

  test.each(ASK_AI_PROVIDERS.map((provider) => [provider.name, provider]))(
    "%s link href matches buildAskAiUrl for the English prompt",
    (_name, provider) => {
      renderRow();

      expect(getLink(provider)).toHaveAttribute("href", buildAskAiUrl(provider, buildDomitsPrompt("en")));
    }
  );

  test("nl adds the Dutch language line to the url providers", () => {
    renderRow("nl");

    const href = getLink(providerById("chatgpt"), "nl").getAttribute("href");
    expect(decodeURIComponent(href)).toContain("\n\nWrite your answer in Dutch.");
  });

  test.each(ASK_AI_PROVIDERS.map((provider) => [provider.name, provider]))(
    "%s link opens in a new tab with noopener noreferrer",
    (_name, provider) => {
      renderRow();

      expect(getLink(provider)).toHaveAttribute("target", "_blank");
      expect(getLink(provider)).toHaveAttribute("rel", "noopener noreferrer");
    }
  );

  test.each(ASK_AI_PROVIDERS.map((provider) => [provider.name, provider]))(
    "%s link has the translated aria-label that contains the visible name",
    (_name, provider) => {
      renderRow("nl");

      const link = getLink(provider, "nl");
      expect(link.getAttribute("aria-label")).toBe(`Vraag ${provider.name} over Domits (opent in een nieuw tabblad)`);
      expect(link).toHaveTextContent(provider.name);
    }
  );

  test.each(ASK_AI_PROVIDERS.map((provider) => [provider.name, provider]))(
    "%s logo is decorative and shows its own file",
    (_name, provider) => {
      const { container } = renderRow();

      const image = getLink(provider).querySelector("img");
      expect(image).toHaveAttribute("alt", "");
      expect(image).toHaveAttribute("src", ASK_AI_LOGOS[provider.id]);
      expect(container.querySelectorAll("img")).toHaveLength(6);
    }
  );

  test("clicking copies the full prompt in the page language", async () => {
    renderRow("de");

    fireEvent.click(getLink(providerById("claude"), "de"));

    expect(writeText).toHaveBeenCalledWith(buildDomitsPrompt("de"));
    await screen.findByText(labelsFor("de").toastCopiedToo);
  });

  test("clicking does not cancel the link navigation", async () => {
    renderRow();

    const notCancelled = fireEvent.click(getLink(providerById("claude")));

    expect(notCancelled).toBe(true);
    await screen.findByText(labelsFor("en").toastCopiedToo);
  });

  test("a url provider shows the copied-too toast", async () => {
    renderRow();

    fireEvent.click(getLink(providerById("chatgpt")));

    expect(await screen.findByText("Question copied too, in case it isn't filled in.")).toBeInTheDocument();
  });

  test.each(["gemini", "deepseek"])("%s shows the paste toast with its name", async (id) => {
    renderRow();
    const provider = providerById(id);

    fireEvent.click(getLink(provider));

    expect(await screen.findByText(`Question copied. Paste it in ${provider.name}.`)).toBeInTheDocument();
  });

  test("shows the copy-failed toast when the clipboard is missing", async () => {
    setClipboard(undefined);
    renderRow();

    fireEvent.click(getLink(providerById("gemini")));

    expect(await screen.findByText("Couldn't copy the question.")).toBeInTheDocument();
    expect(screen.queryByText(/Paste it in/)).not.toBeInTheDocument();
  });

  test("shows the copy-failed toast when the browser denies the write", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderRow();

    fireEvent.click(getLink(providerById("chatgpt")));

    expect(await screen.findByText("Couldn't copy the question.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/copied too/)).not.toBeInTheDocument());
  });
});

describe("footer askAi texts", () => {
  const KEYS = ["heading", "ariaLabel", "pasteHint", "toastCopiedToo", "toastPaste", "toastCopyFailed"];

  test.each(["en", "nl", "de", "es"])("%s defines every key", (language) => {
    const labels = labelsFor(language);

    expect(Object.keys(labels).sort()).toEqual([...KEYS].sort());
    KEYS.forEach((key) => expect(labels[key].trim()).not.toBe(""));
    expect(labels.ariaLabel).toContain("{name}");
    expect(labels.toastPaste).toContain("{name}");
  });
});
