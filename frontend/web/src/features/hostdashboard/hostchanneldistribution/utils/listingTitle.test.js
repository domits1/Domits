import { UNTITLED_LISTING, describeListingTitle } from "./listingTitle";

describe("describeListingTitle", () => {
  test.each([
    ["no listing", undefined],
    ["a missing title", {}],
    ["a null title", { title: null }],
    ["a title that is not a string", { title: 42 }],
    ["an empty title", { title: "" }],
    ["a whitespace title", { title: "   " }],
    ["a single dot", { title: "." }],
    ["a dot with spaces", { title: " . " }],
    ["a dash", { title: "—" }],
    ["only punctuation", { title: "?!-_" }],
  ])("says Untitled listing for %s", (_name, listing) => {
    expect(describeListingTitle(listing)).toBe(UNTITLED_LISTING);
  });

  test.each([
    ["Canal House", "Canal House"],
    ["  Canal House  ", "Canal House"],
    ["Café 2", "Café 2"],
    ["2", "2"],
    ["Ж", "Ж"],
    ["No. 5", "No. 5"],
  ])("keeps the title %j", (title, expected) => {
    expect(describeListingTitle({ title })).toBe(expected);
  });
});
