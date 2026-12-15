import { InvokeCommand } from "@aws-sdk/client-lambda";

export const readUserAttributes = async (client, userId, lookupFailed) => {
  const response = await client.send(
    new InvokeCommand({ FunctionName: "GetUserInfo", Payload: JSON.stringify({ UserId: userId }) })
  );
  if (response.FunctionError) throw lookupFailed();

  const result = JSON.parse(new TextDecoder().decode(response.Payload));
  if (result?.statusCode !== 200) throw lookupFailed();

  return JSON.parse(result.body)?.[0]?.Attributes || [];
};

export const findAttribute = (attributes, name) =>
  attributes.find((attribute) => attribute?.Name === name)?.Value || null;
