import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

const tags = ["Ref", "Sub", "GetAtt", "Select", "Split"].flatMap(tag =>
  ["scalar", "sequence"].map(kind => new yaml.Type(`!${tag}`, { kind, construct: value => ({ [tag]: value }) })));
const template = yaml.safeLoad(fs.readFileSync(path.resolve(__dirname,
  "../../infrastructure/review-requests/template.yaml"), "utf8"), { schema: yaml.Schema.create(tags) });

test("keeps the fifteen-minute schedule disabled until explicitly enabled", () => {
  expect(template.Parameters.ScheduleState.Default).toBe("DISABLED");
  expect(template.Resources.Schedule.Properties).toMatchObject({
    ScheduleExpression: "rate(15 minutes)", State: { Ref: "ScheduleState" },
    Targets: [{ Id: "ReviewRequests", Arn: { Ref: "ReviewSystemLambdaArn" } }],
  });
});

test("scopes scheduler and dependency invocation permissions", () => {
  expect(template.Resources.Permission.Properties).toMatchObject({
    FunctionName: { Ref: "ReviewSystemLambdaArn" }, Action: "lambda:InvokeFunction",
    Principal: "events.amazonaws.com", SourceArn: { GetAtt: "Schedule.Arn" },
    SourceAccount: { Ref: "AWS::AccountId" },
  });
  const statement = template.Resources.EmailInvocation.Properties.PolicyDocument.Statement;
  expect(statement).toHaveLength(1);
  expect(statement[0].Action).toBe("lambda:InvokeFunction");
  expect(statement[0].Resource).toEqual([
    { Sub: "arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:GetUserInfo" },
    { Sub: "arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:EmailNotificationService" },
  ]);
});

test("alarms on uncertain sends, Lambda errors and scheduler delivery failures", () => {
  expect(template.Resources.ReconciliationMetric.Properties.FilterPattern).toBe("{ $.requiresReconciliation = true }");
  for (const name of ["ReconciliationAlarm", "FunctionErrorsAlarm", "ScheduleDeliveryAlarm"]) {
    expect(template.Resources[name].Properties.AlarmActions).toEqual([{ Ref: "AlarmTopicArn" }]);
  }
  expect(template.Resources.FunctionErrorsAlarm.Properties.MetricName).toBe("Errors");
  expect(template.Resources.ScheduleDeliveryAlarm.Properties.MetricName).toBe("FailedInvocations");
});
