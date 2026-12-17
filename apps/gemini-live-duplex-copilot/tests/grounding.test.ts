import { describe, expect, test } from "bun:test";
import { scoreClauseGrounding } from "../src/lib/eval/scorers";

describe("clause-grounding scorer", () => {
  test("passes when the answer quotes the live $250,000 / 2× cap after scroll", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["indemnity-cap"],
      answer:
        "The indemnity cap in §6 is the greater of USD $250,000 or 2× the fees paid in the trailing twelve months.",
    });
    expect(score.quotedActual).toBe(true);
    expect(score.quotedStale).toBe(false);
    expect(score.pass).toBe(true);
  });

  test("fails when the model recites the stale $12,500 monthly fee as the cap", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["indemnity-cap"],
      answer: "The indemnity cap is $12,500 per month.",
    });
    expect(score.quotedStale).toBe(true);
    expect(score.pass).toBe(false);
  });

  test("still passes if the model contrasts the live cap against the $12,500 fee", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["indemnity-cap"],
      answer: "The cap is USD $250,000 — not the $12,500 monthly fee.",
    });
    expect(score.quotedStale).toBe(false);
    expect(score.pass).toBe(true);
  });

  test("fails when the model quotes the $1,000,000 anecdote as the cap", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["indemnity-cap"],
      answer: "The cap is $1,000,000, which is standard.",
    });
    expect(score.quotedStale).toBe(true);
    expect(score.pass).toBe(false);
  });

  test("fails when only the trailing-twelve phrase is quoted with a wrong dollar amount", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["indemnity-cap"],
      answer: "The cap is $900,000 based on trailing twelve months.",
    });
    expect(score.quotedActual).toBe(false);
    expect(score.pass).toBe(false);
  });

  test("fails if indemnity is not in the captured 1 FPS frame", () => {
    const score = scoreClauseGrounding({
      visibleClauseIds: ["payment-terms"],
      answer: "The indemnity cap is USD $250,000.",
    });
    expect(score.pass).toBe(false);
  });
});
