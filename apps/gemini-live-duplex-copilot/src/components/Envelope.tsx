import { forwardRef, useImperativeHandle, useRef } from "react";
import {
  CLAUSES,
  CUSTOMER,
  DOCUMENT_TITLE,
  ENVELOPE_ID,
  FIELD_BY_ID,
  FIELDS,
  isFieldId,
  PROVIDER,
  SIGNER_INITIALS,
  SIGNER_NAME,
} from "../lib/msa";
import { snapshotViewport, type EnvelopeView } from "../lib/frames";
import type { ClauseId, FieldId } from "../lib/types";

export type EnvelopeApi = {
  getView: () => EnvelopeView;
  scrollToClause: (id: ClauseId) => void;
  scrollToField: (id: FieldId) => void;
  captureJpeg: () => string | null;
};

type Props = {
  highlighted: ClauseId | null;
  focusedField: FieldId | null;
  values: Record<FieldId, string>;
  onChangeField: (id: FieldId, value: string) => void;
};

function measure(scroller: HTMLElement): EnvelopeView {
  const rect = scroller.getBoundingClientRect();
  const clauses = [...scroller.querySelectorAll<HTMLElement>("[data-clause-id]")].map((el) => {
    const r = el.getBoundingClientRect();
    return {
      id: el.dataset.clauseId as ClauseId,
      top: r.top - rect.top + scroller.scrollTop,
      bottom: r.bottom - rect.top + scroller.scrollTop,
    };
  });
  const fields = [...scroller.querySelectorAll<HTMLElement>("[data-field-id]")].map((el) => {
    const r = el.getBoundingClientRect();
    return {
      id: el.dataset.fieldId as FieldId,
      top: r.top - rect.top + scroller.scrollTop,
      bottom: r.bottom - rect.top + scroller.scrollTop,
    };
  });
  return { scrollTop: scroller.scrollTop, viewportHeight: scroller.clientHeight, clauses, fields };
}

const Envelope = forwardRef<EnvelopeApi, Props>(function Envelope(
  { highlighted, focusedField, values, onChangeField },
  ref,
) {
  const stageRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);

  useImperativeHandle(ref, () => ({
    getView() {
      const stage = stageRef.current;
      if (!stage) {
        return { scrollTop: 0, viewportHeight: 720, clauses: [], fields: [] };
      }
      return measure(stage);
    },
    scrollToClause(id) {
      stageRef.current
        ?.querySelector(`[data-clause-id="${id}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    },
    scrollToField(id) {
      stageRef.current
        ?.querySelector(`[data-field-id="${id}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    },
    captureJpeg() {
      const paper = paperRef.current;
      const stage = stageRef.current;
      if (!paper || !stage) return null;
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#fbf6ea";
      ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = "#1c1730";
      ctx.font = "18px Georgia, serif";
      const view = snapshotViewport(measure(stage));
      const fieldLines = view.visibleFieldIds.flatMap((id) => {
        if (!isFieldId(id)) return [];
        const field = FIELD_BY_ID[id];
        const filled = values[id].trim();
        return [`FIELD ${id} ${field.label}: ${filled ? filled : "(empty, required)"}`];
      });
      const lines = `${view.visibleText}\n${fieldLines.join("\n")}`.split("\n");
      let y = 36;
      ctx.font = "bold 20px Georgia, serif";
      ctx.fillText("Lumin Sign fixture · 1 FPS viewport", 32, y);
      y = 68;
      ctx.font = "16px Georgia, serif";
      for (const line of lines) {
        const wrapped = wrap(ctx, line, 1216);
        for (const w of wrapped) {
          ctx.fillText(w, 32, y);
          y += 22;
          if (y > 680) break;
        }
        if (y > 680) break;
      }
      ctx.fillStyle = "#7c5cff";
      ctx.fillRect(0, 0, 1280, 8);
      return canvas.toDataURL("image/jpeg", 0.82).split(",")[1] ?? null;
    },
  }));

  return (
    <div className="stage" ref={stageRef}>
      <article className="paper" ref={paperRef}>
        <div className="paper-kicker">
          <span>Lumin Sign · Fixture envelope {ENVELOPE_ID}</span>
          <span>Confidential — evaluation copy</span>
        </div>
        <h2>{DOCUMENT_TITLE}</h2>
        <p className="parties">
          {PROVIDER} / {CUSTOMER}
        </p>
        {CLAUSES.map((clause) => (
          <section key={clause.id}>
            <div
              className={`clause${highlighted === clause.id ? " is-highlighted" : ""}`}
              data-clause-id={clause.id}
            >
              <h3>
                {clause.number}. {clause.title}
              </h3>
              <p>{clause.body}</p>
            </div>
            {FIELDS.filter((f) => f.afterClauseId === clause.id).map((field) => (
              <div
                key={field.id}
                className={`field${field.kind === "signature" ? " signature" : ""}${
                  focusedField === field.id ? " is-focused" : ""
                }`}
                data-field-id={field.id}
              >
                <div>
                  <div className="req">Required {field.kind}</div>
                  <label htmlFor={field.id}>{field.label}</label>
                </div>
                <input
                  id={field.id}
                  value={values[field.id]}
                  placeholder={field.kind === "initials" ? SIGNER_INITIALS : SIGNER_NAME}
                  maxLength={field.kind === "initials" ? 4 : 48}
                  onChange={(e) => onChangeField(field.id, e.target.value)}
                  onFocus={() => onChangeField(field.id, values[field.id])}
                />
              </div>
            ))}
          </section>
        ))}
      </article>
    </div>
  );
});

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(next).width > max && cur) {
      lines.push(cur);
      cur = word;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export default Envelope;
