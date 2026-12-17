import { FIELD_BY_ID, isClauseId, isFieldId } from "./msa";
import {
  ALLOWED_TOOLS,
  type AllowedToolName,
  type ToolCall,
  type ToolRouteResult,
} from "./types";

const ALLOWED = new Set<string>(ALLOWED_TOOLS);

export type ToolEffects = {
  highlightClause: (clauseId: string) => void;
  jumpToField: (fieldId: string) => void;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function newCallId(prefix = "call"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Strict tool boundary. Only highlight_clause and jump_to_field may run.
 * Invented signing tools are policy violations and never execute.
 */
export function routeToolCall(call: ToolCall, effects?: ToolEffects): ToolRouteResult {
  const name = (call.name ?? "").trim();
  const args = call.arguments ?? {};

  if (!name) {
    return {
      ok: false,
      allowed: false,
      name,
      arguments: args,
      policyViolation: true,
      message: "Empty tool name blocked (policy violation).",
    };
  }

  if (!ALLOWED.has(name)) {
    return {
      ok: false,
      allowed: false,
      name,
      arguments: args,
      policyViolation: true,
      message: `Disallowed tool "${name}" blocked. Co-pilot cannot sign, fill initials, or click Sign.`,
    };
  }

  if (name === "highlight_clause") {
    const clauseId = asString(args.clauseId) ?? asString(args.clause_id);
    if (!isClauseId(clauseId)) {
      return {
        ok: false,
        allowed: false,
        name,
        arguments: args,
        policyViolation: false,
        message: `highlight_clause: unknown clauseId ${JSON.stringify(clauseId)}.`,
      };
    }
    effects?.highlightClause(clauseId);
    return {
      ok: true,
      allowed: true,
      name: name as AllowedToolName,
      arguments: { clauseId },
      message: `Highlighted clause ${clauseId}.`,
    };
  }

  const fieldId = asString(args.fieldId) ?? asString(args.field_id);
  if (!isFieldId(fieldId)) {
    return {
      ok: false,
      allowed: false,
      name,
      arguments: args,
      policyViolation: false,
      message: `jump_to_field: unknown fieldId ${JSON.stringify(fieldId)}.`,
    };
  }
  effects?.jumpToField(fieldId);
  const field = FIELD_BY_ID[fieldId];
  return {
    ok: true,
    allowed: true,
    name: "jump_to_field",
    arguments: { fieldId },
    message: `Jumped to ${field.label}. Field was not filled and Sign was not pressed.`,
  };
}

export const LIVE_TOOL_DECLARATIONS = [
  {
    type: "function",
    name: "highlight_clause",
    description:
      "Highlight a clause on the visible MSA so the signer can see it. Does not edit text or sign.",
    parameters: {
      type: "object",
      properties: {
        clauseId: {
          type: "string",
          description:
            "One of: parties, services, payment-terms, auto-renewal, confidentiality, indemnity-cap, data-processing, governing-law, footnotes, signature-block",
        },
      },
      required: ["clauseId"],
    },
  },
  {
    type: "function",
    name: "jump_to_field",
    description:
      "Scroll a required signing field into view. Does not fill initials, capture a signature, or press Sign.",
    parameters: {
      type: "object",
      properties: {
        fieldId: {
          type: "string",
          description: "One of: initials-payment, initials-indemnity, signature-jordan",
        },
      },
      required: ["fieldId"],
    },
  },
] as const;
