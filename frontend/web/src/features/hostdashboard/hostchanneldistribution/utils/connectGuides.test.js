import { connectGuidePath, describeConnectGuide } from "./connectGuides";

const sectionIds = (guide) => guide.sections.map((section) => section.id);

describe("describeConnectGuide", () => {
  test("Booking.com has a part on Booking.com and a part in Domits, in that order", () => {
    const guide = describeConnectGuide("booking-com");

    expect(guide.platformName).toBe("Booking.com");
    expect(sectionIds(guide)).toEqual(["on-platform", "in-domits"]);
    expect(guide.sections.map((section) => section.title)).toEqual(["On Booking.com", "In Domits"]);
  });

  test("Booking.com: 3 steps in the Extranet and 4 in Domits, each with a picture", () => {
    const [onPlatform, inDomits] = describeConnectGuide("booking-com").sections;

    expect(onPlatform.steps).toHaveLength(3);
    expect(inDomits.steps).toHaveLength(4);
    [...onPlatform.steps, ...inDomits.steps].forEach((step) => expect(step.image).toBeTruthy());
  });

  test("Booking.com tells the host to keep the property ID, and to enter it as Hotel ID in Domits", () => {
    const [onPlatform, inDomits] = describeConnectGuide("booking-com").sections;

    expect(onPlatform.steps.map((step) => step.text).join(" ")).toMatch(/property ID/);
    expect(inDomits.steps.map((step) => step.text).join(" ")).toMatch(/Hotel ID/);
  });

  test.each(["booking-com", "airbnb", "vrbo"])("%s: every step has text, and every picture has alt text", (slug) => {
    const steps = describeConnectGuide(slug).sections.flatMap((section) => section.steps);

    expect(steps.length).toBeGreaterThan(0);
    steps.forEach((step) => {
      expect(step.text).toBeTruthy();
      if (step.image) expect(step.alt).toBeTruthy();
    });
  });

  test.each([
    ["airbnb", "On Airbnb"],
    ["vrbo", "On Vrbo"],
  ])("%s has both parts", (slug, firstTitle) => {
    const guide = describeConnectGuide(slug);

    expect(sectionIds(guide)).toEqual(["on-platform", "in-domits"]);
    expect(guide.sections[0].title).toBe(firstTitle);
  });

  test.each([
    ["airbnb", 0, 4],
    ["vrbo", 1, 3],
  ])("%s: %i picture(s) on the platform part and %i in the Domits part", (slug, onPlatformPictures, inDomitsPictures) => {
    const [onPlatform, inDomits] = describeConnectGuide(slug).sections;
    const pictures = (section) => section.steps.filter((step) => step.image).length;

    expect(pictures(onPlatform)).toBe(onPlatformPictures);
    expect(pictures(inDomits)).toBe(inDomitsPictures);
  });

  test.each([
    ["booking-com", "bookingcom", "Booking.com"],
    ["airbnb", "airbnb", "Airbnb"],
    ["vrbo", "vrbo", "Vrbo"],
  ])("%s: the Create picture shows that platform's Channex screen, not another one's", (slug, fileMark, name) => {
    const createStep = describeConnectGuide(slug).sections[1].steps[0];

    expect(createStep.image).toContain(`create-${fileMark}`);
    expect(createStep.alt).toContain(name);
  });

  test("Airbnb tells the host to check that the listing is published", () => {
    const text = describeConnectGuide("airbnb")
      .sections[1].steps.map((step) => step.text)
      .join(" ");

    expect(text).toMatch(/Published/);
  });

  test("Vrbo warns that the owner's phone gets a sign-in code", () => {
    const text = describeConnectGuide("vrbo")
      .sections.flatMap((section) => section.steps)
      .map((step) => step.text)
      .join(" ");

    expect(text).toMatch(/code/);
  });

  test.each(["expedia", "Booking-com", "", "constructor", undefined])("%p has no guide", (slug) => {
    expect(describeConnectGuide(slug)).toBeNull();
  });
});

describe("connectGuidePath", () => {
  test.each([
    ["BookingCom", "/hostdashboard/distribution/guide/booking-com"],
    ["Airbnb", "/hostdashboard/distribution/guide/airbnb"],
    ["Vrbo", "/hostdashboard/distribution/guide/vrbo"],
  ])("%s → %s", (otaCode, path) => {
    expect(connectGuidePath(otaCode)).toBe(path);
  });

  test("can point straight at the Domits part", () => {
    expect(connectGuidePath("Vrbo", { section: "in-domits" })).toBe("/hostdashboard/distribution/guide/vrbo#in-domits");
  });

  test("a platform without a guide has no path", () => {
    expect(connectGuidePath("Expedia")).toBeNull();
  });
});
