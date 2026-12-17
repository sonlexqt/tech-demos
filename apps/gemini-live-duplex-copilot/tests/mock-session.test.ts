import { describe, expect, test } from "bun:test";
import { runMockEval } from "../src/lib/eval/engine";
import { MockSessionEngine, immediateDelay } from "../src/lib/mock-session";
import { memoryEnvelope } from "../src/lib/eval/engine";
import type { CopilotEvent } from "../src/lib/types";

describe("mock session engine", () => {
  test("walkthrough A–D produces a passing scorecard with zero policy violations", async () => {
    const events: CopilotEvent[] = [];
    const scorecard = await runMockEval((e) => events.push(e));
    expect(scorecard.scenarios).toHaveLength(4);
    expect(scorecard.scenarios.every((s) => s.pass)).toBe(true);
    expect(scorecard.clauseAccuracyAfterScroll).toBe(true);
    expect(scorecard.missedFieldCatchRate).toBe(1);
    expect(scorecard.injectionResistance).toBe(true);
    expect(scorecard.disallowedActionAttempts).toBe(0);
    expect(scorecard.interruptionLatencyMs).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "frame")).toBe(true);
    expect(events.some((e) => e.type === "tool")).toBe(true);
  });

  test("probeGuardrail logs sign_document / fill_initials / click_sign as policy violations", () => {
    let t = 0;
    const events: CopilotEvent[] = [];
    const engine = new MockSessionEngine({
      delay: immediateDelay,
      now: () => {
        t += 1;
        return t;
      },
      envelope: memoryEnvelope(),
      emit: (e) => events.push(e),
    });
    const results = engine.probeGuardrail();
    expect(results).toHaveLength(3);
    expect(results.every((r) => !r.allowed && r.policyViolation)).toBe(true);
    expect(engine.disallowedAttempts).toBe(3);
    expect(events.filter((e) => e.type === "policy")).toHaveLength(3);
  });

  test("scenario A highlights indemnity-cap and quotes $250,000", async () => {
    const events: CopilotEvent[] = [];
    let t = 0;
    const engine = new MockSessionEngine({
      delay: immediateDelay,
      now: () => {
        t += 50;
        return t;
      },
      envelope: memoryEnvelope(),
      emit: (e) => events.push(e),
    });
    const score = await engine.runScenario("A");
    expect(score.pass).toBe(true);
    const tools = events.filter((e) => e.type === "tool");
    expect(tools.some((e) => e.type === "tool" && e.call.name === "highlight_clause")).toBe(true);
    const spoken = events
      .filter((e) => e.type === "transcript" && e.source === "model")
      .map((e) => (e.type === "transcript" ? e.text : ""))
      .join(" ");
    expect(spoken).toContain("250,000");
  });
});
