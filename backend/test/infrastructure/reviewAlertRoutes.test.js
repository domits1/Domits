import { readFileSync } from "node:fs";
const template = JSON.parse(readFileSync("infrastructure/review-alerts/template.json", "utf8"));
const resources = template.Resources;

test("alert resources attach to the existing reviews path with the correct hierarchy", () => {
  for (const [name, parent, part] of [["Alerts", "ReviewsResourceId", "alerts"], ["AlertId", "AlertsResource", "{id}"],
    ["Read", "AlertIdResource", "read"], ["Dismiss", "AlertIdResource", "dismiss"]]) {
    expect(resources[`${name}Resource`]).toMatchObject({ Type: "AWS::ApiGateway::Resource", Properties: {
      RestApiId: { Ref: "RestApiId" }, ParentId: { Ref: parent }, PathPart: part,
    } });
  }
  expect(resources.AlertAuthorizer.Properties).toMatchObject({ Type: "COGNITO_USER_POOLS",
    IdentitySource: "method.request.header.Authorization", ProviderARNs: [{ Ref: "CognitoUserPoolArn" }] });
});

test.each([["Alerts", "GET", "reviews/alerts"], ["Read", "PATCH", "reviews/alerts/*/read"],
  ["Dismiss", "PATCH", "reviews/alerts/*/dismiss"]])("%s is authenticated, routed and narrowly permitted", (name, verb, path) => {
  expect(resources[`${name}Method`].Properties).toMatchObject({ HttpMethod: verb,
    ResourceId: { Ref: `${name}Resource` }, AuthorizationType: "COGNITO_USER_POOLS", AuthorizerId: { Ref: "AlertAuthorizer" },
    Integration: { Type: "AWS_PROXY", IntegrationHttpMethod: "POST",
      Uri: { "Fn::Sub": expect.stringContaining("${ReviewSystemLambdaArn}/invocations") } },
  });
  expect(resources[`${name}Permission`].Properties).toMatchObject({ Action: "lambda:InvokeFunction",
    Principal: "apigateway.amazonaws.com", FunctionName: { Ref: "ReviewSystemLambdaArn" }, SourceAccount: { Ref: "AWS::AccountId" },
    SourceArn: { "Fn::Sub": `arn:$\{AWS::Partition}:execute-api:$\{AWS::Region}:$\{AWS::AccountId}:$\{RestApiId}/*/${verb}/${path}` },
  });
  const options = resources[`${name}Options`].Properties;
  expect(options).toMatchObject({ HttpMethod: "OPTIONS", AuthorizationType: "NONE", Integration: { Type: "MOCK" } });
  expect(options.Integration.IntegrationResponses[0].ResponseParameters).toMatchObject({
    "method.response.header.Access-Control-Allow-Headers": "'Content-Type,Authorization'",
    "method.response.header.Access-Control-Allow-Methods": `'${verb},OPTIONS'`,
  });
});
