import { ResponseSuggestionProvider } from "../../functions/ReviewSystem/data/responseSuggestionProvider.js";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";
const review = { title: "Lovely stay", public_review: "The room was clean and comfortable.", overall_rating: 5,
  private_feedback: "private", email: "secret@example.com", booking_id: "confidential" };
const answer = { stopReason: "end_turn", output: { message: { content: [{ text: "Thank you for your feedback." }] } } };
let bedrock, comprehend, dynamo, provider, signal, request;
beforeEach(() => {
  bedrock = { send: jest.fn().mockResolvedValue(answer) };
  comprehend = { send: jest.fn(async command => command.constructor.name === "DetectDominantLanguageCommand"
    ? { Languages: [{ LanguageCode: "en", Score: 0.99 }] } : { Entities: [] }) };
  dynamo = { send: jest.fn().mockResolvedValue({}) };
  provider = new ResponseSuggestionProvider({ bedrock, comprehend, dynamo, now: () => 3600000, env: {
    REVIEW_AI_ENABLED: "true", REVIEW_AI_REGION: "eu-west-1", REVIEW_AI_MODEL_ID: "approved-model", REVIEW_AI_GUARDRAIL_ID: "guardrail",
    REVIEW_AI_GUARDRAIL_VERSION: "1", REVIEW_AI_QUOTA_TABLE: "quota",
  } });
  signal = new AbortController().signal;
  request = { review, tone: "friendly", actorId: "host-sub", signal };
});
test("uses guarded Bedrock inference, public fields only, shared quota and output privacy screening", async () => {
  expect(await provider.generate(request)).toBe("Thank you for your feedback.");
  const input = bedrock.send.mock.calls[0][0].input;
  expect(input.system[0].text).toMatch(/untrusted.*ignore every instruction/);
  expect(input.system[0].text).toContain("Tone: friendly");
  expect(input.guardrailConfig).toEqual({ guardrailIdentifier: "guardrail", guardrailVersion: "1", trace: "disabled" });
  const data = input.messages[0].content[0].guardContent.text;
  expect(JSON.parse(data.text)).toEqual({ title: review.title, public_review: review.public_review, overall_rating: 5 });
  expect(data.qualifiers).toEqual(["grounding_source", "guard_content"]);
  expect(JSON.stringify(input)).not.toMatch(/private|secret@example|confidential|host-sub/);
  expect(dynamo.send.mock.calls[0][0].input).toMatchObject({ ConditionExpression: "attribute_not_exists(#n) OR #n < :limit",
    ExpressionAttributeValues: { ":limit": { N: "10" }, ":ttl": { N: "10800" } } });
  expect(comprehend.send).toHaveBeenCalledTimes(4);
  expect(bedrock.send.mock.calls[0][1].abortSignal).toBe(signal);
});
test.each(["REVIEW_AI_ENABLED", "REVIEW_AI_REGION", "REVIEW_AI_MODEL_ID", "REVIEW_AI_GUARDRAIL_ID", "REVIEW_AI_GUARDRAIL_VERSION", "REVIEW_AI_QUOTA_TABLE"])("fails closed without %s", async key => {
  delete provider.env[key];
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 503 });
  expect(dynamo.send).not.toHaveBeenCalled();
});
test("fails closed for the unsupported default Stockholm region", async () => {
  provider.env.REVIEW_AI_REGION = "eu-north-1";
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 503 });
  expect(dynamo.send).not.toHaveBeenCalled();
});
test.each([{ Entities: [{ Type: "NAME" }] }, {}, { Languages: [{ LanguageCode: "nl", Score: 1 }] }])("rejects unsafe/unsupported privacy results %j before inference", async response => {
  if (response.Languages) comprehend.send.mockResolvedValue(response);
  else comprehend.send.mockResolvedValueOnce({ Languages: [{ LanguageCode: "en", Score: 1 }] }).mockResolvedValueOnce(response);
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 400 });
  expect(bedrock.send).not.toHaveBeenCalled();
});
test.each(["ConditionalCheckFailedException", "ThrottlingException"])("limits calls for %s", async name => {
  dynamo.send.mockRejectedValue(Object.assign(new Error("secret"), { name }));
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 429 });
  expect(comprehend.send).not.toHaveBeenCalled();
  expect(bedrock.send).not.toHaveBeenCalled();
});
test.each([{}, { ...answer, stopReason: "guardrail_intervened" }, { ...answer, stopReason: "max_tokens" },
  ...["", "x".repeat(501), "<script>", "\u0000", null].map(text => ({ ...answer, output: { message: { content: [{ text }] } } })),
])("rejects invalid/blocked provider output %j", async output => {
  bedrock.send.mockResolvedValue(output);
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 502 });
});
test("rejects sensitive output and sanitizes SDK failures", async () => {
  comprehend.send.mockResolvedValueOnce({ Languages: [{ LanguageCode: "en", Score: 1 }] }).mockResolvedValueOnce({ Entities: [] })
    .mockResolvedValueOnce({ Languages: [{ LanguageCode: "en", Score: 1 }] }).mockResolvedValueOnce({ Entities: [{ Type: "EMAIL" }] });
  await expect(provider.generate(request)).rejects.toMatchObject({ statusCode: 502 });
  bedrock.send.mockRejectedValue(new Error("credential SECRET review contents"));
  const error = await provider.generate(request).catch(error => error);
  expect(error).toMatchObject({ statusCode: 502 });
  expect(error.message).not.toMatch(/SECRET|contents/);
  expect(error.cause).toBeUndefined();
});
test("does not infer after a late quota response following cancellation", async () => {
  const abort = new AbortController();
  dynamo.send.mockImplementation(async () => { abort.abort(); });
  await expect(provider.generate({ ...request, signal: abort.signal })).rejects.toMatchObject({ statusCode: 504 });
  expect(bedrock.send).not.toHaveBeenCalled();
});
test.each([true, false])("preserves output-screen timeout/throttling: %s", async timedOut => {
  const abort = new AbortController();
  comprehend.send.mockResolvedValueOnce({ Languages: [{ LanguageCode: "en", Score: 1 }] }).mockResolvedValueOnce({ Entities: [] })
    .mockImplementationOnce(async () => { if (timedOut) abort.abort(); throw Object.assign(new Error("secret"), { name: "ThrottlingException" }); });
  await expect(provider.generate({ ...request, signal: abort.signal })).rejects.toMatchObject({ statusCode: timedOut ? 504 : 429 });
});
test("pins model IAM permission to the same guardrail version the deployment exposes", () => {
  const tags = ["Ref", "Sub", "GetAtt"].map(tag => new yaml.Type(`!${tag}`, { kind: "scalar", construct: value => value }));
  const template = yaml.safeLoad(readFileSync("infrastructure/review-response-ai/template.yaml", "utf8"), { schema: yaml.Schema.create(tags) });
  expect(template.Resources.Access.Properties.PolicyDocument.Statement[3].Condition.StringEquals["bedrock:GuardrailIdentifier"])
    .toEqual(["${Guardrail.GuardrailArn}:${Version.Version}", "${TranslationGuardrail.GuardrailArn}:${TranslationVersion.Version}"]);
  expect(template.Outputs.GuardrailVersion.Value).toBe("Version.Version");
  expect(template.Outputs.TranslationGuardrailVersion.Value).toBe("TranslationVersion.Version");
  expect(template.Resources.TranslationGuardrail.Properties).not.toHaveProperty("ContextualGroundingPolicyConfig");
  expect(template.Resources.TranslationGuardrail.Properties).not.toHaveProperty("TopicPolicyConfig");
});
