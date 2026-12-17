import { COPILOT_SYSTEM_INSTRUCTION } from "../src/lib/system-instruction";
import { LIVE_TOOL_DECLARATIONS } from "../src/lib/tools";
import { API_VERSION, MODEL_ID } from "../src/lib/types";

const GEMINI_REST = "https://generativelanguage.googleapis.com";

export type SessionMint = {
  mode: "live";
  model: string;
  apiVersion: string;
  interactionId: string;
  authToken: string;
  expiresAt?: string;
};

export type SessionError = {
  mode: "mock";
  error: string;
};

type Env = Record<string, string | undefined>;

export function hasApiKey(env: Env = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim());
}

export async function mintLiveSession(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SessionMint> {
  const createRes = await fetchImpl(`${GEMINI_REST}/${API_VERSION}/interactions?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL_ID,
      store: false,
      system_instruction: COPILOT_SYSTEM_INSTRUCTION,
      tools: LIVE_TOOL_DECLARATIONS,
      generation_config: {
        thinking_level: "medium",
        speech_config: [{ voice: "Fola", language: "en-US" }],
        audio_config: { input_stream: "audio/pcm;rate=16000" },
      },
    }),
  });
  const created = (await createRes.json()) as { id?: string; error?: { message?: string } };
  if (!createRes.ok || !created.id) {
    throw new Error(created.error?.message ?? `Failed to create interaction (${createRes.status})`);
  }

  const expire = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const tokenRes = await fetchImpl(
    `${GEMINI_REST}/${API_VERSION}/interactions/${encodeURIComponent(created.id)}/auth_tokens?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expire_time: expire }),
    },
  );
  const tokenJson = (await tokenRes.json()) as {
    auth_token?: string;
    expires_at?: string;
    error?: { message?: string };
  };
  if (!tokenRes.ok || !tokenJson.auth_token) {
    throw new Error(tokenJson.error?.message ?? `Failed to mint auth_token (${tokenRes.status})`);
  }

  return {
    mode: "live",
    model: MODEL_ID,
    apiVersion: API_VERSION,
    interactionId: created.id,
    authToken: tokenJson.auth_token,
    expiresAt: tokenJson.expires_at ?? expire,
  };
}

export async function handleSessionRequest(
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: number; body: SessionMint | SessionError }> {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) {
    return {
      status: 200,
      body: {
        mode: "mock",
        error: "GEMINI_API_KEY is not set. Running in mock mode; the API key never leaves the server.",
      },
    };
  }
  try {
    const minted = await mintLiveSession(key, fetchImpl);
    return { status: 200, body: minted };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: 502, body: { mode: "mock", error: message } };
  }
}
