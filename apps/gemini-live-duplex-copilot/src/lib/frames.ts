import { visibleTextForClauses } from "./msa";
import type { ClauseId, FieldId, ScreenFrame, ViewportSnapshot } from "./types";
import { VIDEO_FPS } from "./types";

export type EnvelopeView = {
  scrollTop: number;
  clauses: Array<{ id: ClauseId; top: number; bottom: number }>;
  fields: Array<{ id: FieldId; top: number; bottom: number }>;
  viewportHeight: number;
};

export function snapshotViewport(view: EnvelopeView, ts = 0): ViewportSnapshot {
  const viewTop = view.scrollTop;
  const viewBottom = view.scrollTop + view.viewportHeight;
  const overlaps = (top: number, bottom: number) => bottom > viewTop && top < viewBottom;
  const visibleClauseIds = view.clauses.filter((c) => overlaps(c.top, c.bottom)).map((c) => c.id);
  const visibleFieldIds = view.fields.filter((f) => overlaps(f.top, f.bottom)).map((f) => f.id);
  return {
    ts,
    scrollTop: view.scrollTop,
    visibleClauseIds,
    visibleFieldIds,
    visibleText: visibleTextForClauses(visibleClauseIds),
  };
}

/** 1 FPS sampler: keep at most one frame per 1000ms bucket. Faster frames are dropped. */
export function createFrameSampler(
  capture: () => ViewportSnapshot,
  fps = VIDEO_FPS,
): {
  maybeCapture: (now: number) => ScreenFrame | null;
  reset: () => void;
} {
  const interval = 1000 / fps;
  let last = -Infinity;
  return {
    maybeCapture(now: number) {
      if (now - last < interval) return null;
      last = now;
      const snap = capture();
      return {
        ...snap,
        ts: now,
        mimeType: "image/jpeg",
        width: 1280,
        height: 720,
      };
    },
    reset() {
      last = -Infinity;
    },
  };
}

/**
 * Simulate a fast scroll across a field and sample at 1 FPS.
 * Used by tests and the mock engine to show the 1 FPS blind spot.
 */
export function simulateFastScroll(input: {
  fieldTop: number;
  fieldBottom: number;
  viewportHeight: number;
  fromScroll: number;
  toScroll: number;
  durationMs: number;
  fps?: number;
  otherClauses?: EnvelopeView["clauses"];
}): ScreenFrame[] {
  const fps = input.fps ?? VIDEO_FPS;
  const frames: ScreenFrame[] = [];
  const steps = Math.max(1, Math.ceil(input.durationMs / 16));
  const sampler = createFrameSampler(() => {
    return snapshotViewport({
      scrollTop: currentScroll,
      viewportHeight: input.viewportHeight,
      clauses: input.otherClauses ?? [],
      fields: [{ id: "initials-payment", top: input.fieldTop, bottom: input.fieldBottom }],
    });
  }, fps);
  let currentScroll = input.fromScroll;
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * input.durationMs;
    currentScroll =
      input.fromScroll + ((input.toScroll - input.fromScroll) * i) / steps;
    const frame = sampler.maybeCapture(t);
    if (frame) frames.push(frame);
  }
  return frames;
}
