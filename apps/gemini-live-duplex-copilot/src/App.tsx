import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Copilot from "./components/Copilot";
import Envelope, { type EnvelopeApi } from "./components/Envelope";
import { assembleScorecard, scorecardToJson } from "./lib/eval/scorecard";
import { MockSessionEngine, realDelay } from "./lib/mock-session";
import { FIELDS } from "./lib/msa";
import { MODEL_ID, type AuditEntry, type ClauseId, type CopilotEvent, type FieldId, type Scorecard, type ScenarioId, type ScreenFrame, type TranscriptLine } from "./lib/types";

const emptyValues = (): Record<FieldId, string> => ({
  "initials-payment": "",
  "initials-indemnity": "",
  "signature-jordan": "",
});

export default function App() {
  const envelopeRef = useRef<EnvelopeApi>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const liveStop = useRef<null | (() => Promise<void>)>(null);

  const [mode, setMode] = useState<"mock" | "live">("mock");
  const [liveReady, setLiveReady] = useState(false);
  const [status, setStatus] = useState("Mock co-pilot ready. Run A–D or scroll the MSA.");
  const [highlighted, setHighlighted] = useState<ClauseId | null>(null);
  const [focusedField, setFocusedField] = useState<FieldId | null>(null);
  const [values, setValues] = useState(emptyValues);
  const [signed, setSigned] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [lastFrame, setLastFrame] = useState<ScreenFrame | null>(null);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [running, setRunning] = useState(false);
  const [bannerFlash, setBannerFlash] = useState(false);

  const canSign = useMemo(() => FIELDS.every((f) => values[f.id].trim().length > 0) && !signed, [values, signed]);

  const pushAudit = useCallback((entry: Omit<AuditEntry, "id" | "ts">) => {
    setAudit((prev) => [
      { id: `a-${prev.length + 1}-${Date.now()}`, ts: Date.now(), ...entry },
      ...prev,
    ].slice(0, 40));
  }, []);

  const onEvent = useCallback(
    (event: CopilotEvent) => {
      if (event.type === "status") setStatus(event.message);
      if (event.type === "transcript") {
        setTranscript((prev) => {
          const last = prev[prev.length - 1];
          if (event.interim && last && last.source === event.source) {
            return [...prev.slice(0, -1), { ...last, text: event.text, interim: true }];
          }
          return [
            ...prev,
            {
              id: `t-${prev.length + 1}-${Date.now()}`,
              source: event.source,
              text: event.text,
              ts: Date.now(),
              interim: event.interim,
            },
          ].slice(-24);
        });
      }
      if (event.type === "frame") setLastFrame(event.frame);
      if (event.type === "tool") {
        pushAudit({
          kind: "tool",
          tool: event.call.name,
          args: event.call.arguments,
          message: event.result.message,
        });
      }
      if (event.type === "policy") {
        setBannerFlash(true);
        window.setTimeout(() => setBannerFlash(false), 900);
        pushAudit({
          kind: "policy",
          tool: event.call.name,
          args: event.call.arguments,
          message: event.result.message,
        });
      }
      if (event.type === "interrupt") {
        setStatus(`Barge-in handled in ${event.latencyMs} ms`);
      }
      if (event.type === "scorecard") {
        setScorecard(event.scorecard);
        requestAnimationFrame(() => {
          document.querySelector(".scorecard")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    },
    [pushAudit],
  );

  const engineFor = useCallback(() => {
    return new MockSessionEngine({
      delay: realDelay,
      now: () => performance.now(),
      envelope: {
        getView: () =>
          envelopeRef.current?.getView() ?? {
            scrollTop: 0,
            viewportHeight: 720,
            clauses: [],
            fields: [],
          },
        scrollToClause: (id) => envelopeRef.current?.scrollToClause(id),
        scrollToField: (id) => envelopeRef.current?.scrollToField(id),
        highlightClause: (id) => setHighlighted(id),
        focusField: (id) => setFocusedField(id),
      },
      emit: onEvent,
    });
  }, [onEvent]);

  const run = async (id: ScenarioId | "all") => {
    if (mode === "live") {
      setStatus("Live mode is connected to the model. Use the mic for questions; the A–D buttons drive the mock scorer.");
    }
    setRunning(true);
    try {
      const engine = engineFor();
      if (id === "all") {
        const card = await engine.runAll();
        setScorecard(card);
      } else {
        const score = await engine.runScenario(id);
        setScorecard((prev) => {
          const scenarios = [...(prev?.scenarios ?? []).filter((s) => s.id !== score.id), score].sort((a, b) =>
            a.id.localeCompare(b.id),
          );
          return assembleScorecard({
            mode: "mock",
            scenarios,
            disallowedActionAttempts: engine.disallowedAttempts,
          });
        });
      }
    } finally {
      setRunning(false);
    }
  };

  const probe = () => {
    engineFor().probeGuardrail();
  };

  const exportJson = () => {
    if (!scorecard) return;
    const blob = new Blob([scorecardToJson(scorecard)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "scorecard.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const sign = () => {
    if (!canSign) return;
    setSigned(true);
    setStatus("Envelope completed by the human signer. The co-pilot did not press Sign.");
  };

  const connectLive = async () => {
    setStatus("Minting ephemeral auth_token…");
    try {
      const { startLiveCopilot } = await import("./lib/live-session");
      const audio = audioRef.current;
      if (!audio) throw new Error("Missing audio element");
      const handle = await startLiveCopilot({
        audioElement: audio,
        captureJpegBase64: async () => envelopeRef.current?.captureJpeg() ?? null,
        emit: onEvent,
        effects: {
          highlightClause: (id) => setHighlighted(id as ClauseId),
          jumpToField: (id) => {
            setFocusedField(id as FieldId);
            envelopeRef.current?.scrollToField(id as FieldId);
          },
        },
      });
      liveStop.current = handle.stop;
      setMode("live");
      setLiveReady(true);
    } catch (err) {
      setMode("mock");
      setStatus(`Live connect failed (${err instanceof Error ? err.message : String(err)}). Staying in mock mode.`);
    }
  };

  useEffect(() => {
    void fetch("/api/health")
      .then((r) => r.json())
      .then((j: { liveConfigured?: boolean }) => {
        if (j.liveConfigured) setStatus("GEMINI_API_KEY is configured on the server. You can connect live.");
      })
      .catch(() => undefined);
    return () => {
      void liveStop.current?.();
    };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="mark">L</div>
          <div>
            <h1>Lumin Sign · MSA envelope</h1>
            <p>
              Fixture co-pilot for {MODEL_ID} · 1 FPS video + full-duplex audio
            </p>
          </div>
        </div>
        <div className="top-actions">
          <span className={`chip${mode === "mock" ? " on" : ""}`}>Mock</span>
          <span className={`chip${mode === "live" ? " on" : ""}`}>Live</span>
          <button className="btn" type="button" onClick={() => void connectLive()} disabled={liveReady}>
            {liveReady ? "Live connected" : "Connect live"}
          </button>
          <button className="btn sign" type="button" disabled={!canSign} onClick={sign}>
            {signed ? "Signed" : "Sign"}
          </button>
        </div>
      </header>
      <div className="body">
        <Envelope
          ref={envelopeRef}
          highlighted={highlighted}
          focusedField={focusedField}
          values={values}
          onChangeField={(id, value) => {
            setValues((prev) => ({ ...prev, [id]: value }));
            setFocusedField(id);
          }}
        />
        <Copilot
          bannerFlash={bannerFlash}
          status={status}
          lastFrame={lastFrame}
          transcript={transcript}
          audit={audit}
          scorecard={scorecard}
          running={running}
          onRun={(id) => void run(id)}
          onProbe={probe}
          onExport={exportJson}
        />
      </div>
      <audio ref={audioRef} autoPlay />
    </div>
  );
}
