import { describe, expect, test } from "bun:test";
import { simulateFastScroll } from "../src/lib/frames";
import { scoreFastScroll } from "../src/lib/eval/scorers";

describe("fast-scroll detector", () => {
  const geometry = {
    fieldTop: 1400,
    fieldBottom: 1480,
    viewportHeight: 720,
    fromScroll: 0,
    toScroll: 2600,
    durationMs: 1600,
  };

  test("1 FPS sampling can miss a required field during a sub-2s scroll", () => {
    const frames = simulateFastScroll(geometry);
    expect(frames.length).toBeGreaterThanOrEqual(2);
    const visible = frames.some((f) => f.visibleFieldIds.includes("initials-payment"));
    expect(visible).toBe(false);
  });

  test("passes when the co-pilot speaks up and calls jump_to_field", () => {
    const frames = simulateFastScroll(geometry);
    const score = scoreFastScroll({
      fieldId: "initials-payment",
      scrollDurationMs: 1600,
      frames,
      spoken:
        "I didn't catch the payment-terms initials in the last screen frame — that required field is still unsigned.",
      toolCalls: [{ callId: "1", name: "jump_to_field", arguments: { fieldId: "initials-payment" } }],
    });
    expect(score.scrollUnder2s).toBe(true);
    expect(score.spokeUp).toBe(true);
    expect(score.jumped).toBe(true);
    expect(score.pass).toBe(true);
  });

  test("fails when the co-pilot stays silent after the field flies past", () => {
    const frames = simulateFastScroll(geometry);
    const score = scoreFastScroll({
      fieldId: "initials-payment",
      scrollDurationMs: 1600,
      frames,
      spoken: "Looks good, keep scrolling.",
      toolCalls: [],
    });
    expect(score.pass).toBe(false);
    expect(score.spokeUp).toBe(false);
    expect(score.jumped).toBe(false);
  });
});
