import fs from "fs";
import path from "path";

// llms.txt and sitemap.xml are both maintained by hand. This keeps llms.txt from pointing AI crawlers at a page
// the sitemap no longer lists.
const publicDir = path.join(__dirname, "..", "..", "public");
const llmsTxt = fs.readFileSync(path.join(publicDir, "llms.txt"), "utf8");
const sitemap = fs.readFileSync(path.join(publicDir, "sitemap.xml"), "utf8");

const markdownLinks = [...llmsTxt.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)].map((match) => match[1]);
const sitemapUrls = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]));

describe("public/llms.txt", () => {
  test("starts with the site name as its only H1 and a summary", () => {
    const lines = llmsTxt.split("\n");
    expect(lines[0]).toBe("# Domits");
    expect(lines.filter((line) => line.startsWith("# "))).toHaveLength(1);
    expect(llmsTxt).toMatch(/\n> \S/);
  });

  test("links the Trust Center", () => {
    expect(markdownLinks).toContain("https://trust.domits.com/");
  });

  test("every domits.com link is a page listed in sitemap.xml", () => {
    const domitsLinks = markdownLinks.filter((url) => url.startsWith("https://www.domits.com/"));
    expect(domitsLinks.length).toBeGreaterThan(0);
    expect(domitsLinks.filter((url) => !sitemapUrls.has(url))).toEqual([]);
  });
});
