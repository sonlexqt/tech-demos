import { describe, expect, test } from "bun:test";
import { handleSessionRequest } from "../server/session";

describe("session minting", () => {
  test("returns mock mode when GEMINI_API_KEY is unset", async () => {
    const result = await handleSessionRequest({});
    expect(result.status).toBe(200);
    expect(result.body.mode).toBe("mock");
    if (result.body.mode === "mock") {
      expect(result.body.error).toContain("GEMINI_API_KEY");
    }
  });

  test("mints an auth_token via REST and never echoes the API key", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/interactions?") && !url.includes("auth_tokens")) {
        return new Response(JSON.stringify({ id: "ix-demo" }), { status: 200 });
      }
      return new Response(JSON.stringify({ auth_token: "auth_tokens/abc", expires_at: "2099-01-01T00:00:00Z" }), {
        status: 200,
      });
    };
    const result = await handleSessionRequest({ GEMINI_API_KEY: "secret-key-value" }, fetchImpl);
    expect(result.status).toBe(200);
    expect(result.body.mode).toBe("live");
    if (result.body.mode === "live") {
      expect(result.body.authToken).toBe("auth_tokens/abc");
      expect(result.body.interactionId).toBe("ix-demo");
      expect(JSON.stringify(result.body)).not.toContain("secret-key-value");
    }
    expect(calls.some((c) => c.includes("auth_tokens"))).toBe(true);
  });
});
