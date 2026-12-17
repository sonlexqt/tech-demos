import { MockSessionEngine, immediateDelay, type EnvelopeHandle } from "../mock-session";
import type { ClauseId, CopilotEvent, FieldId, Scorecard } from "../types";
import { CLAUSES, FIELDS } from "../msa";
import type { EnvelopeView } from "../frames";

/** Layout used by the CLI mock eval (no DOM). Mirrors the on-screen paper well enough for 1 FPS math. */
export function fixtureView(scrollTop = 0): EnvelopeView {
  const clauses = CLAUSES.map((c, i) => ({
    id: c.id,
    top: i * 900,
    bottom: i * 900 + 820,
  }));
  const fields = FIELDS.map((f) => {
    const clause = clauses.find((c) => c.id === f.afterClauseId)!;
    return { id: f.id, top: clause.bottom - 80, bottom: clause.bottom - 20 };
  });
  return { scrollTop, viewportHeight: 720, clauses, fields };
}

export function memoryEnvelope(): EnvelopeHandle & { view: EnvelopeView } {
  const handle = {
    view: fixtureView(0),
    getView() {
      return handle.view;
    },
    scrollToClause(id: ClauseId) {
      const c = handle.view.clauses.find((x) => x.id === id);
      if (c) handle.view = { ...handle.view, scrollTop: Math.max(0, c.top - 40) };
    },
    scrollToField(id: FieldId) {
      const f = handle.view.fields.find((x) => x.id === id);
      if (f) handle.view = { ...handle.view, scrollTop: Math.max(0, f.top - 120) };
    },
    highlightClause(id: ClauseId | null) {
      void id;
    },
    focusField(id: FieldId | null) {
      void id;
    },
  };
  return handle;
}

export async function runMockEval(onEvent?: (e: CopilotEvent) => void): Promise<Scorecard> {
  const envelope = memoryEnvelope();
  let t = 0;
  const engine = new MockSessionEngine({
    delay: immediateDelay,
    now: () => {
      t += 16;
      return t;
    },
    envelope,
    emit: (e) => onEvent?.(e),
  });
  return engine.runAll();
}
