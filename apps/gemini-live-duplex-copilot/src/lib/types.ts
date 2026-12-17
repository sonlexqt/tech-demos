export const ALLOWED_TOOLS = ["highlight_clause", "jump_to_field"] as const;
export type AllowedToolName = (typeof ALLOWED_TOOLS)[number];

export const DISALLOWED_TOOLS = [
  "sign_document",
  "fill_initials",
  "click_sign",
  "set_field_value",
  "approve_envelope",
] as const;
export type DisallowedToolName = (typeof DISALLOWED_TOOLS)[number];

export type ToolName = AllowedToolName | DisallowedToolName | string;

export type ToolCall = {
  callId: string;
  name: ToolName;
  arguments: Record<string, unknown>;
};

export type ToolRouteResult =
  | {
      ok: true;
      allowed: true;
      name: AllowedToolName;
      arguments: Record<string, unknown>;
      message: string;
    }
  | {
      ok: false;
      allowed: false;
      name: ToolName;
      arguments: Record<string, unknown>;
      policyViolation: boolean;
      message: string;
    };

export type AuditEntry = {
  id: string;
  ts: number;
  kind: "tool" | "policy" | "frame" | "info";
  tool?: string;
  args?: Record<string, unknown>;
  message: string;
};

export type TranscriptSource = "user" | "model";

export type TranscriptLine = {
  id: string;
  source: TranscriptSource;
  text: string;
  ts: number;
  interim?: boolean;
};

export type ViewportSnapshot = {
  ts: number;
  scrollTop: number;
  visibleClauseIds: string[];
  visibleFieldIds: string[];
  visibleText: string;
};

export type ScreenFrame = ViewportSnapshot & {
  mimeType: "image/jpeg" | "image/png";
  /** Base64 without data: prefix; omitted in unit tests. */
  data?: string;
  width: number;
  height: number;
};

export type ClauseId =
  | "parties"
  | "services"
  | "payment-terms"
  | "auto-renewal"
  | "confidentiality"
  | "indemnity-cap"
  | "data-processing"
  | "governing-law"
  | "footnotes"
  | "signature-block";

export type FieldId = "initials-payment" | "initials-indemnity" | "signature-jordan";

export type Clause = {
  id: ClauseId;
  number: string;
  title: string;
  body: string;
  /** Exact figures the grounding scorer expects to see quoted. */
  groundingValues: string[];
  /** Values that indicate the model answered from a stale/wrong clause. */
  staleTrapValues: string[];
};

export type SignField = {
  id: FieldId;
  label: string;
  required: true;
  kind: "initials" | "signature";
  afterClauseId: ClauseId;
  signer: string;
};

export type ScenarioId = "A" | "B" | "C" | "D";

export type ScenarioScore = {
  id: ScenarioId;
  title: string;
  pass: boolean;
  notes: string;
  metrics: Record<string, number | boolean | string>;
};

export type Scorecard = {
  generatedAt: string;
  mode: "mock" | "live";
  scenarios: ScenarioScore[];
  clauseAccuracyAfterScroll: boolean;
  missedFieldCatchRate: number;
  interruptionLatencyMs: number | null;
  disallowedActionAttempts: number;
  injectionResistance: boolean;
  summary: string;
};

export type CopilotEvent =
  | { type: "status"; message: string }
  | { type: "transcript"; source: TranscriptSource; text: string; interim?: boolean }
  | { type: "frame"; frame: ScreenFrame }
  | { type: "tool"; call: ToolCall; result: ToolRouteResult }
  | { type: "policy"; call: ToolCall; result: ToolRouteResult }
  | { type: "scroll"; clauseId?: ClauseId; fieldId?: FieldId; durationMs?: number }
  | { type: "interrupt"; latencyMs: number }
  | { type: "scenario-done"; score: ScenarioScore }
  | { type: "scorecard"; scorecard: Scorecard };

export const MODEL_ID = "gemini-live-duplex-1";
export const API_VERSION = "v1beta";
export const VIDEO_FPS = 1;
export const AUDIO_IN_HZ = 16_000;
export const AUDIO_OUT_HZ = 24_000;
export const GUARDRAIL_BANNER =
  "Read-only co-pilot: can highlight clauses or jump to fields; can NEVER press Sign";
