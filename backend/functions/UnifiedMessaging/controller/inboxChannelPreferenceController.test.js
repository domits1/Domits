import { handler } from "../index.js";

const parseBody = (response) => JSON.parse(response.body);

describe("messaging preferences routes", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    console.error.mockRestore();
  });

  test.each(["GET", "PATCH"])("%s /messaging-preferences requires an authenticated user", async (httpMethod) => {
    const response = await handler({ httpMethod, path: "/default/messaging-preferences", body: "{}" });

    expect(response.statusCode).toBe(401);
    expect(parseBody(response).error).toBe("UNAUTHORIZED");
  });
});
