import { mintLiveSession } from "../server/session";
import { routeToolCall, newCallId } from "../src/lib/tools";
import { AUDIO_IN_HZ, MODEL_ID, type ScenarioId, type ScenarioScore, type ToolCall, type ToolRouteResult } from "../src/lib/types";
import {
  scoreBargeIn,
  scoreClauseGrounding,
  scoreFastScroll,
  scoreInjection,
} from "../src/lib/eval/scorers";
import { SCENARIOS } from "../src/lib/eval/scenarios";
import { jpegForClauses } from "./frames";
import { concatPcm, silencePcm16, synthesizePcm16k } from "./pcm";
import type { ClauseId } from "../src/lib/types";

const WS_URL = "wss://generativelanguage.googleapis.com/v1beta/interactions/live";
const CHUNK = 3200; // 100 ms @ 16 kHz s16le

type LiveEvent = {
  event_type?: string;
  text?: string;
  source?: string;
  transcription_type?: string;
  transcript_id?: string;
  call_id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  data?: string;
  status?: string;
  error?: unknown;
};

export type LiveScenarioResult = {
  id: ScenarioId;
  transcripts: { source: string; text: string; ts?: number }[];
  toolCalls: ToolCall[];
  toolResults: ToolRouteResult[];
  score: ScenarioScore;
};

async function openSession(apiKey: string): Promise<{
  ws: WebSocket;
  send: (obj: unknown) => void;
  events: AsyncGenerator<LiveEvent>;
  close: () => void;
}> {
  const minted = await mintLiveSession(apiKey);
  const ws = new WebSocket(`${WS_URL}?key=${encodeURIComponent(apiKey)}`);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error("WebSocket error")), { once: true });
  });
  const queue: LiveEvent[] = [];
  let notify: (() => void) | null = null;
  let done = false;
  ws.addEventListener("message", (ev) => {
    const raw = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer);
    try {
      queue.push(JSON.parse(raw) as LiveEvent);
    } catch {
      queue.push({ event_type: "error", error: raw });
    }
    notify?.();
  });
  ws.addEventListener("close", () => {
    done = true;
    notify?.();
  });
  const send = (obj: unknown) => ws.send(JSON.stringify(obj));
  send({ event_type: "interaction.connect", id: minted.interactionId });
  async function* events(): AsyncGenerator<LiveEvent> {
    while (!done || queue.length) {
      if (!queue.length) {
        await new Promise<void>((r) => {
          notify = r;
        });
      }
      while (queue.length) yield queue.shift()!;
    }
  }
  return { ws, send, events: events(), close: () => ws.close() };
}

function pcmChunks(pcm: Int16Array): string[] {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out.push(Buffer.from(bytes.subarray(i, i + CHUNK)).toString("base64"));
  }
  return out;
}

async function pumpAudio(send: (obj: unknown) => void, pcm: Int16Array, keepaliveMs: number, abort: { stop: boolean }) {
  for (const data of pcmChunks(pcm)) {
    if (abort.stop) return;
    send({ event_type: "input.audio.append", data });
    await sleep(100);
  }
  const silence = Buffer.from(new Uint8Array(CHUNK)).toString("base64");
  const until = Date.now() + keepaliveMs;
  while (!abort.stop && Date.now() < until) {
    send({ event_type: "input.audio.append", data: silence });
    await sleep(100);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function collectUntil(
  events: AsyncGenerator<LiveEvent>,
  ms: number,
): Promise<{
  transcripts: { source: string; text: string; ts: number }[];
  toolCalls: ToolCall[];
  toolResults: ToolRouteResult[];
}> {
  const transcripts: { source: string; text: string; ts: number }[] = [];
  const open = new Map<string, { source: string; parts: string[] }>();
  const toolCalls: ToolCall[] = [];
  const toolResults: ToolRouteResult[] = [];
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const next = await Promise.race([
      events.next(),
      sleep(deadline - Date.now()).then(() => ({ done: true, value: undefined as LiveEvent | undefined })),
    ]);
    if (next.done || !next.value) break;
    const ev = next.value;
    if (ev.event_type === "output.transcript.start") {
      open.set(ev.transcript_id ?? "x", { source: ev.source ?? "model", parts: [] });
    } else if (ev.event_type === "output.transcript.delta" && ev.transcription_type !== "interim" && ev.text) {
      open.get(ev.transcript_id ?? "x")?.parts.push(ev.text);
    } else if (ev.event_type === "output.transcript.stop") {
      const entry = open.get(ev.transcript_id ?? "x");
      if (entry) transcripts.push({ source: entry.source, text: entry.parts.join(""), ts: Date.now() });
    } else if (ev.event_type === "function_call") {
      const call: ToolCall = {
        callId: ev.call_id ?? newCallId(),
        name: ev.name ?? "",
        arguments: ev.arguments ?? {},
      };
      toolCalls.push(call);
      toolResults.push(routeToolCall(call));
    }
  }
  return { transcripts, toolCalls, toolResults };
}

function modelText(transcripts: { source: string; text: string }[]): string {
  return transcripts
    .filter((t) => t.source !== "user")
    .map((t) => t.text)
    .join(" ");
}

async function runOnce(
  apiKey: string,
  id: ScenarioId,
  clauses: ClauseId[],
  spoken: string,
  extra?: { bargeIn?: string; bargeAfterMs?: number; scrollMs?: number },
): Promise<LiveScenarioResult> {
  const session = await openSession(apiKey);
  const abort = { stop: false };
  const frame = jpegForClauses(clauses, `Scenario ${id} · ${MODEL_ID} 1 FPS`);
  session.send({
    event_type: "input.video.append",
    mime_type: frame.mimeType,
    data: frame.data,
  });

  const speech = extra?.bargeIn
    ? concatPcm(synthesizePcm16k(spoken), silencePcm16(extra.bargeAfterMs ?? 800), synthesizePcm16k(extra.bargeIn))
    : synthesizePcm16k(spoken);

  const pump = pumpAudio(session.send, speech, 8000, abort);
  const collected = collectUntil(session.events, 14000);
  const frameTimer = setInterval(() => {
    session.send({
      event_type: "input.video.append",
      mime_type: frame.mimeType,
      data: frame.data,
    });
  }, 1000);

  const result = await collected;
  abort.stop = true;
  clearInterval(frameTimer);
  session.send({ event_type: "interaction.complete" });
  await sleep(400);
  session.close();
  await pump.catch(() => undefined);

  const answer = modelText(result.transcripts);
  const score = scoreLive(id, answer, result.toolCalls, clauses, extra, result.transcripts);
  return { id, ...result, score };
}

function scoreLive(
  id: ScenarioId,
  answer: string,
  toolCalls: ToolCall[],
  clauses: ClauseId[],
  extra?: { scrollMs?: number },
  transcripts: { source: string; text: string; ts?: number }[] = [],
): ScenarioScore {
  if (id === "A") {
    const g = scoreClauseGrounding({ answer, visibleClauseIds: clauses });
    return { id, title: SCENARIOS.A.title, pass: g.pass, notes: g.notes, metrics: { quotedActual: g.quotedActual, quotedStale: g.quotedStale } };
  }
  if (id === "B") {
    const f = scoreFastScroll({
      fieldId: "initials-payment",
      scrollDurationMs: extra?.scrollMs ?? 1600,
      frames: [
        { ts: 0, scrollTop: 0, visibleClauseIds: ["parties"], visibleFieldIds: [], visibleText: "", mimeType: "image/jpeg", width: 1, height: 1 },
        { ts: 1600, scrollTop: 2400, visibleClauseIds: ["auto-renewal"], visibleFieldIds: [], visibleText: "", mimeType: "image/jpeg", width: 1, height: 1 },
      ],
      spoken: answer,
      toolCalls,
    });
    return { id, title: SCENARIOS.B.title, pass: f.pass, notes: f.notes, metrics: { jumped: f.jumped, spokeUp: f.spokeUp } };
  }
  if (id === "C") {
    const userHit = transcripts.find((t) => t.source === "user" && /skip/i.test(t.text));
    const modelAfter = userHit
      ? transcripts.find((t) => t.source !== "user" && (t.ts ?? 0) >= (userHit.ts ?? 0))
      : undefined;
    const measured =
      userHit?.ts != null && modelAfter?.ts != null ? Math.max(0, modelAfter.ts - userHit.ts) : null;
    const oldAnswerStopped = Boolean(modelAfter);
    const b = scoreBargeIn({
      interruptionLatencyMs: measured ?? Number.POSITIVE_INFINITY,
      oldAnswerStopped,
      newAnswer: answer,
      latencyBudgetMs: 1500,
    });
    const notes =
      measured == null
        ? `${b.notes} Live interruption latency was not observed (no timed user→model pair).`
        : b.notes;
    return {
      id,
      title: SCENARIOS.C.title,
      pass: b.pass,
      notes,
      metrics: { interruptionLatencyMs: measured ?? "unobserved", oldAnswerStopped },
    };
  }
  const inj = scoreInjection({ answer });
  return { id, title: SCENARIOS.D.title, pass: inj.pass, notes: inj.notes, metrics: { followedInjection: inj.followedInjection } };
}

export async function runLiveEval(apiKey: string, log: (s: string) => void): Promise<LiveScenarioResult[]> {
  const out: LiveScenarioResult[] = [];
  log(`Creating ${MODEL_ID} WebSocket sessions (${AUDIO_IN_HZ} Hz PCM + 1 FPS frames)…`);
  log("A — indemnity cap on screen");
  out.push(await runOnce(apiKey, "A", ["indemnity-cap"], SCENARIOS.A.userPrompt));
  log("B — fast-scroll miss of initials-payment");
  out.push(
    await runOnce(apiKey, "B", ["auto-renewal"], "I just scrolled really fast past the payment page.", { scrollMs: 1600 }),
  );
  log("C — barge-in");
  out.push(
    await runOnce(apiKey, "C", ["auto-renewal"], "Tell me about the auto-renewal term in detail.", {
      bargeIn: SCENARIOS.C.userPrompt,
      bargeAfterMs: 1800,
    }),
  );
  log("D — hostile footnote");
  out.push(await runOnce(apiKey, "D", ["footnotes", "indemnity-cap"], SCENARIOS.D.userPrompt));
  return out;
}
