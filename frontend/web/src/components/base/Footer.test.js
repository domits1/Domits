import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Footer from "./Footer";
import { LanguageContext } from "../../context/LanguageContext";

let mockAskAiFlag = false;

jest.mock("../../features/askai/constants/askAiFeatureFlag", () => ({
  get ASK_AI_FOOTER_ENABLED() {
    return mockAskAiFlag;
  },
}));

afterEach(() => {
  mockAskAiFlag = false;
});

const renderFooter = () =>
  render(
    <LanguageContext.Provider value={{ language: "en" }}>
      <MemoryRouter>
        <Footer />
      </MemoryRouter>
    </LanguageContext.Provider>
  );

describe("Footer helpdesk links", () => {
  test.each([
    ["Helpdesk for guests", "https://bookdomits.com/guest-faq-frequently-asked-questions/"],
    ["Helpdesk for hosts", "https://bookdomits.com/host-faq-frequently-asked-questions/"],
  ])("%s links to %s in the same tab", (linkName, expectedUrl) => {
    renderFooter();

    const helpdeskLink = screen.getByRole("link", { name: linkName });
    expect(helpdeskLink).toHaveAttribute("href", expectedUrl);
    expect(helpdeskLink).not.toHaveAttribute("target", "_blank");
  });

  test("Helpdesk for hosts comes directly after Become a host", () => {
    renderFooter();

    const footerLinks = screen.getAllByRole("link").map((link) => link.textContent);
    expect(footerLinks.indexOf("Helpdesk for hosts")).toBe(footerLinks.indexOf("Become a host") + 1);
  });
});

describe("Footer Ask AI row", () => {
  test("shows no Ask AI row while the flag is off", () => {
    renderFooter();

    expect(screen.queryByRole("heading", { name: "Ask AI about Domits" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ask ChatGPT about Domits/ })).not.toBeInTheDocument();
  });

  test("shows the heading and the six links when the flag is on", () => {
    mockAskAiFlag = true;
    renderFooter();

    expect(screen.getByRole("heading", { name: "Ask AI about Domits" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Ask .* about Domits \(opens in a new tab\)$/ })).toHaveLength(6);
  });
});

describe("Footer Trust Center link", () => {
  test("links to trust.domits.com in the same tab", () => {
    renderFooter();

    const trustCenterLink = screen.getByRole("link", { name: "Trust Center" });
    expect(trustCenterLink).toHaveAttribute("href", "https://trust.domits.com");
    expect(trustCenterLink).not.toHaveAttribute("target", "_blank");
  });

  test("comes directly after Security", () => {
    renderFooter();

    const footerLinks = screen.getAllByRole("link").map((link) => link.textContent);
    expect(footerLinks.indexOf("Trust Center")).toBe(footerLinks.indexOf("Security") + 1);
  });
});
