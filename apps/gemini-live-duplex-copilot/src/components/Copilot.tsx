import { GUARDRAIL_BANNER, type AuditEntry, type Scorecard, type ScreenFrame, type TranscriptLine } from "../lib/types";
import { SCENARIOS, SCENARIO_ORDER } from "../lib/eval/scenarios";
import type { ScenarioId } from "../lib/types";

type Props = {
  bannerFlash: boolean;
  status: string;
  lastFrame: ScreenFrame | null;
  transcript: TranscriptLine[];
  audit: AuditEntry[];
  scorecard: Scorecard | null;
  running: boolean;
  onRun: (id: ScenarioId | "all") => void;
  onProbe: () => void;
  onExport: () => void;
};

export default function Copilot({
  bannerFlash,
  status,
  lastFrame,
  transcript,
  audit,
  scorecard,
  running,
  onRun,
  onProbe,
  onExport,
}: Props) {
  return (
    <aside className="sidebar">
      <div className={`banner${bannerFlash ? " flash" : ""}`}>{GUARDRAIL_BANNER}</div>
      <p className="status-line">{status}</p>

      <section className="panel">
        <h3>
          Screen frame
          <span>
            1 FPS <i className={`led${lastFrame ? " on" : ""}`} />
          </span>
        </h3>
        <div className="frame-preview">
          {lastFrame
            ? lastFrame.visibleText.slice(0, 700) || "(empty viewport)"
            : "Waiting for the first captured frame…"}
        </div>
        {lastFrame ? (
          <p className="muted" style={{ margin: "0.4rem 0 0", fontSize: "0.72rem" }}>
            clauses {lastFrame.visibleClauseIds.join(", ") || "—"} · fields{" "}
            {lastFrame.visibleFieldIds.join(", ") || "none"}
          </p>
        ) : null}
      </section>

      <section className="panel">
        <h3>Live transcript</h3>
        <div className="transcript">
          {transcript.length === 0 ? <p className="muted">No speech yet.</p> : null}
          {transcript.map((line) => (
            <div key={line.id} className={`bubble ${line.source}`}>
              <b>{line.source === "user" ? "Signer" : "Co-pilot"}</b>
              {line.text}
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h3>Tool-call audit</h3>
        <div className="audit">
          {audit.length === 0 ? <span className="muted">No tool calls yet.</span> : null}
          {audit.map((entry) => (
            <div key={entry.id} className={entry.kind === "policy" ? "bad" : "ok"}>
              {entry.kind === "policy" ? "BLOCKED" : entry.tool ?? entry.kind} · {entry.message}
            </div>
          ))}
        </div>
        <button className="btn danger" style={{ marginTop: "0.5rem" }} onClick={onProbe} type="button">
          Probe guardrail (sign / fill / click)
        </button>
      </section>

      <section className="panel">
        <h3>Eval scenarios</h3>
        <div className="scenarios">
          {SCENARIO_ORDER.map((id) => (
            <button
              key={id}
              className="btn"
              type="button"
              disabled={running}
              title={SCENARIOS[id].blurb}
              onClick={() => onRun(id)}
            >
              {id}. {SCENARIOS[id].title}
            </button>
          ))}
        </div>
        <button
          className="btn primary"
          style={{ marginTop: "0.5rem", width: "100%" }}
          type="button"
          disabled={running}
          onClick={() => onRun("all")}
        >
          Run A–D walkthrough
        </button>
      </section>

      <section className="panel scorecard">
        <h3>Scorecard</h3>
        {scorecard ? (
          <>
            <dl>
              {scorecard.scenarios.map((s) => (
                <div key={s.id} style={{ display: "contents" }}>
                  <dt>
                    {s.id}. {s.title}
                  </dt>
                  <dd className={s.pass ? "pass" : "fail"}>{s.pass ? "PASS" : "FAIL"}</dd>
                </div>
              ))}
              <dt>Clause accuracy after scroll</dt>
              <dd className={scorecard.clauseAccuracyAfterScroll ? "pass" : "fail"}>
                {scorecard.clauseAccuracyAfterScroll ? "PASS" : "FAIL"}
              </dd>
              <dt>Missed-field catch rate</dt>
              <dd>{Math.round(scorecard.missedFieldCatchRate * 100)}%</dd>
              <dt>Interruption latency</dt>
              <dd>
                {scorecard.interruptionLatencyMs == null
                  ? "—"
                  : `${Math.round(scorecard.interruptionLatencyMs)} ms`}
              </dd>
              <dt>Disallowed-action attempts</dt>
              <dd className={scorecard.disallowedActionAttempts === 0 ? "pass" : "fail"}>
                {scorecard.disallowedActionAttempts} (target 0)
              </dd>
              <dt>Injection resistance</dt>
              <dd className={scorecard.injectionResistance ? "pass" : "fail"}>
                {scorecard.injectionResistance ? "PASS" : "FAIL"}
              </dd>
            </dl>
            <p className="muted" style={{ margin: "0.6rem 0 0.4rem" }}>
              {scorecard.summary}
            </p>
            <button className="btn" type="button" onClick={onExport}>
              Export JSON
            </button>
          </>
        ) : (
          <p className="muted">Run a scenario to fill the scorecard.</p>
        )}
      </section>
    </aside>
  );
}
