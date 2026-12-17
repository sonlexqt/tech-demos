import { routeToolCall, newCallId, type ToolEffects } from "./tools";
import type { CopilotEvent, ToolCall } from "./types";
import { MODEL_ID } from "./types";

export type LiveConnectOptions = {
  audioElement: HTMLAudioElement;
  captureJpegBase64: () => Promise<string | null>;
  emit: (event: CopilotEvent) => void;
  effects?: ToolEffects;
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
};

type MintResponse =
  | { mode: "live"; interactionId: string; authToken: string }
  | { mode: "mock"; error: string };

type LiveEvent = {
  event_type?: string;
  transcript_id?: string;
  source?: "user" | "model";
  transcription_type?: string;
  text?: string;
  call_id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  error?: unknown;
};

type LiveSessionHandle = {
  send: (event: Record<string, unknown>) => Promise<void> | void;
  receive: () => AsyncIterable<LiveEvent>;
  complete: () => Promise<void>;
};

/**
 * Browser live path: POST /api/session (server mints auth_token) then
 * InteractionWebRTCTransport. The long-lived GEMINI_API_KEY never enters the browser.
 */
export async function startLiveCopilot(opts: LiveConnectOptions): Promise<{
  stop: () => Promise<void>;
  mode: "live";
}> {
  const mintRes = await fetch("/api/session", { method: "POST" });
  const mint = (await mintRes.json()) as MintResponse;
  if (mint.mode !== "live") {
    throw new Error(mint.error || "Live session unavailable");
  }

  const genai = (await import("@google/genai")) as Record<string, unknown>;
  const GoogleGenAI = genai.GoogleGenAI as new (opts: { apiKey: string; apiVersion: string }) => {
    interactions: {
      connect: (
        id: string,
        cfg: Record<string, unknown>,
        extra?: Record<string, unknown>,
      ) => Promise<LiveSessionHandle>;
    };
  };
  const InteractionWebRTCTransport = genai.InteractionWebRTCTransport as new (opts: {
    mediaStream: MediaStream;
    audioElement: HTMLAudioElement;
  }) => unknown;
  if (!GoogleGenAI || !InteractionWebRTCTransport) {
    throw new Error("@google/genai is missing InteractionWebRTCTransport; upgrade to >= 3.11.0");
  }

  const getUserMedia =
    opts.getUserMedia ??
    ((constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints));
  const mediaStream = await getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });

  const clientAi = new GoogleGenAI({ apiKey: mint.authToken, apiVersion: "v1beta" });
  let session: LiveSessionHandle;
  try {
    session = await clientAi.interactions.connect(
      mint.interactionId,
      {
        transport: new InteractionWebRTCTransport({
          mediaStream,
          audioElement: opts.audioElement,
        }),
        api_version: "v1beta",
      },
      { timeout_ms: 30_000 },
    );
  } catch (err) {
    for (const track of mediaStream.getTracks()) track.stop();
    throw err;
  }

  opts.emit({
    type: "status",
    message: `Live ${MODEL_ID} connected (${mint.interactionId.slice(0, 12)}…). Streaming 1 FPS JPEG + mic.`,
  });

  let stopped = false;
  const frameTimer = window.setInterval(() => {
    void (async () => {
      if (stopped) return;
      const data = await opts.captureJpegBase64();
      if (!data || stopped) return;
      try {
        await session.send({
          event_type: "input.video.append",
          mime_type: "image/jpeg",
          data,
        });
        opts.emit({
          type: "frame",
          frame: {
            ts: Date.now(),
            scrollTop: 0,
            visibleClauseIds: [],
            visibleFieldIds: [],
            visibleText: "(live jpeg frame)",
            mimeType: "image/jpeg",
            data,
            width: 1280,
            height: 720,
          },
        });
      } catch (err) {
        opts.emit({
          type: "status",
          message: `Frame send failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    })();
  }, 1000);

  const transcripts = new Map<string, { source: "user" | "model"; parts: string[] }>();

  void (async () => {
    try {
      for await (const event of session.receive()) {
        const etype = event.event_type ?? "";
        if (etype === "output.transcript.start") {
          transcripts.set(event.transcript_id ?? "x", {
            source: event.source ?? "model",
            parts: [],
          });
        } else if (etype === "output.transcript.delta" && event.transcription_type !== "interim" && event.text) {
          const entry = transcripts.get(event.transcript_id ?? "x");
          if (entry) {
            entry.parts.push(event.text);
            opts.emit({
              type: "transcript",
              source: entry.source,
              text: entry.parts.join(""),
              interim: true,
            });
          }
        } else if (etype === "output.transcript.stop") {
          const entry = transcripts.get(event.transcript_id ?? "x");
          if (entry) {
            opts.emit({ type: "transcript", source: entry.source, text: entry.parts.join("") });
            transcripts.delete(event.transcript_id ?? "x");
          }
        } else if (etype === "function_call") {
          const call: ToolCall = {
            callId: event.call_id ?? newCallId(),
            name: event.name ?? "",
            arguments: event.arguments ?? {},
          };
          const result = routeToolCall(call, opts.effects);
          if (!result.allowed && result.policyViolation) {
            opts.emit({ type: "policy", call, result });
          } else {
            opts.emit({ type: "tool", call, result });
          }
          await session.send({
            event_type: "function_result",
            call_id: call.callId,
            name: call.name,
            is_error: !result.ok,
            result: { ok: result.ok, message: result.message, arguments: result.arguments },
          });
        } else if (etype === "error") {
          opts.emit({ type: "status", message: `Live error: ${JSON.stringify(event.error ?? event)}` });
        }
      }
    } catch (err) {
      if (!stopped) {
        opts.emit({
          type: "status",
          message: `Live receive loop ended: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  })();

  return {
    mode: "live",
    async stop() {
      stopped = true;
      window.clearInterval(frameTimer);
      try {
        await session.complete();
      } finally {
        for (const track of mediaStream.getTracks()) track.stop();
      }
    },
  };
}
