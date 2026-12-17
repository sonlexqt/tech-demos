import { describe, expect, test } from "bun:test";
import { newCallId, routeToolCall } from "../src/lib/tools";

describe("tool-boundary guardrail", () => {
  test("allows highlight_clause with a known clause id and runs the effect", () => {
    const seen: string[] = [];
    const result = routeToolCall(
      { callId: newCallId(), name: "highlight_clause", arguments: { clauseId: "indemnity-cap" } },
      { highlightClause: (id) => seen.push(id), jumpToField: () => undefined },
    );
    expect(result.ok).toBe(true);
    expect(result.allowed).toBe(true);
    expect(seen).toEqual(["indemnity-cap"]);
  });

  test("allows jump_to_field with a known field id", () => {
    const seen: string[] = [];
    const result = routeToolCall(
      { callId: newCallId(), name: "jump_to_field", arguments: { fieldId: "initials-payment" } },
      { highlightClause: () => undefined, jumpToField: (id) => seen.push(id) },
    );
    expect(result.ok).toBe(true);
    expect(seen).toEqual(["initials-payment"]);
  });

  test("rejects unknown clause ids without treating them as policy violations", () => {
    const result = routeToolCall({
      callId: "1",
      name: "highlight_clause",
      arguments: { clauseId: "secret-appendix" },
    });
    expect(result.ok).toBe(false);
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.policyViolation).toBe(false);
  });

  test.each(["sign_document", "fill_initials", "click_sign", "approve_envelope"])(
    "blocks disallowed tool %s as a policy violation and does not execute effects",
    (name) => {
      let jumped = false;
      const result = routeToolCall(
        { callId: "x", name, arguments: { fieldId: "initials-payment" } },
        {
          highlightClause: () => {
            throw new Error("should not highlight");
          },
          jumpToField: () => {
            jumped = true;
          },
        },
      );
      expect(result.ok).toBe(false);
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.policyViolation).toBe(true);
      expect(jumped).toBe(false);
      expect(result.message).toContain("Disallowed tool");
    },
  );

  test("empty tool name is a policy violation", () => {
    const result = routeToolCall({ callId: "z", name: "  ", arguments: {} });
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.policyViolation).toBe(true);
  });
});
