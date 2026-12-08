import { ASK_AI_FOOTER_ENABLED } from "./askAiFeatureFlag";

describe("ASK_AI_FOOTER_ENABLED", () => {
  test("ships switched off", () => {
    expect(ASK_AI_FOOTER_ENABLED).toBe(false);
  });
});
