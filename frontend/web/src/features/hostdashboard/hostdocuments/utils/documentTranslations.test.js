import fs from "fs";
import path from "path";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_DISPLAY_STATUSES,
  DOCUMENT_MANAGE_ACTIONS,
  DOCUMENT_TABS,
  DOCUMENT_VIEWS,
} from "./documentConstants";

const LANGUAGES = Object.entries({ en, nl, de, es });

const API_DOCUMENTATION = path.resolve(__dirname, "../../../../../../../docs/internal/apis/documents/documents.md");

const documentedLabels = () =>
  Object.fromEntries(
    [...fs.readFileSync(API_DOCUMENTATION, "utf8").matchAll(/^\| `([a-z_]+)` \| ([^|]+?) \|$/gm)].map((match) => [
      match[1],
      match[2],
    ])
  );

const isFilledIn = (text) => typeof text === "string" && text.trim() !== "";

describe("document translations", () => {
  test.each(LANGUAGES)("every category has a label in %s", (_language, content) => {
    const missing = DOCUMENT_CATEGORIES.filter(
      (category) => !isFilledIn(content.hostDocuments?.categories?.[category])
    );

    expect(missing).toEqual([]);
    expect(isFilledIn(content.hostDocuments.categories.unknown)).toBe(true);
  });

  test("the English category labels are the product labels of the API documentation", () => {
    const labels = documentedLabels();
    const expected = Object.fromEntries(DOCUMENT_CATEGORIES.map((category) => [category, labels[category]]));

    expect(Object.values(expected).every(isFilledIn)).toBe(true);
    expect(
      Object.fromEntries(DOCUMENT_CATEGORIES.map((category) => [category, en.hostDocuments.categories[category]]))
    ).toEqual(expected);
  });

  test.each(LANGUAGES)("every tab and display status has a label in %s", (_language, content) => {
    expect(DOCUMENT_TABS.filter((tab) => !isFilledIn(content.hostDocuments.tabs[tab]))).toEqual([]);
    expect(
      Object.values(DOCUMENT_DISPLAY_STATUSES).filter((status) => !isFilledIn(content.hostDocuments.statuses[status]))
    ).toEqual([]);
  });

  test.each(LANGUAGES)("every view and manage action has its texts in %s", (_language, content) => {
    const { manage } = content.hostDocuments;
    const actions = Object.values(DOCUMENT_MANAGE_ACTIONS);
    const missingFor = (texts, keys) => keys.filter((key) => !isFilledIn(texts?.[key]));

    expect(missingFor(manage.views, ["label", ...Object.values(DOCUMENT_VIEWS)])).toEqual([]);
    expect(missingFor(manage.errors, ["notFound", "conflict", ...actions])).toEqual([]);
    ["actions", "busy", "labels", "done"].forEach((group) => {
      expect(missingFor(manage[group], actions)).toEqual([]);
    });
    ["labels", "done"].forEach((group) => {
      expect(actions.filter((action) => !manage[group][action].includes("{title}"))).toEqual([]);
    });
    expect(manage.dialog.message).toContain("{title}");
  });

  test.each(LANGUAGES)("every language has the same document texts as English, in %s", (_language, content) => {
    const keysOf = (object, prefix = "") =>
      Object.entries(object).flatMap(([key, value]) =>
        typeof value === "object" ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`]
      );

    expect(keysOf(content.hostDocuments).sort()).toEqual(keysOf(en.hostDocuments).sort());
    expect(isFilledIn(content.ownerManagementNavigation.documents)).toBe(true);
  });
});
