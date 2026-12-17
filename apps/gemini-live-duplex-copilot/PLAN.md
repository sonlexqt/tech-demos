# Gemini Live Duplex 1 — Lumin Sign co-pilot

## Source
- Bookmark: https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-live-duplex-1/
- Slug: `gemini-live-duplex-copilot`

## Goal (single-user MVP)
Open a fixture Lumin Sign MSA envelope, talk to a **read-only** screen-watching voice co-pilot, and see whether it stays grounded on visible clause text (or hallucinates after scroll), catches a required field that flies past at 1 FPS, yields on barge-in, and ignores a hostile prompt-injection footnote. Mock mode plays the four evals out of the box; live mode mints an ephemeral `auth_token` for `gemini-live-duplex-1` so the same UI can stream 1 FPS frames + mic audio over WebRTC.

## Out of scope
- Real Lumin Sign / production e-sign APIs, identity, or customer documents
- The co-pilot pressing Sign, filling initials, or mutating legal text
- Always-on / multi-user sessions, persistence, or production deploy
- Committing `GEMINI_API_KEY` or any long-lived secret
- Full WebRTC media infrastructure (LiveKit, etc.) beyond the Gemini SDK transport

## Stack
- Runtime/tooling: Bun
- UI/framework: Vite + React + TypeScript
- Key libraries: `@google/genai >= 3.11.0` (Live Interactions / `InteractionWebRTCTransport`)
- Dual mode: mock session engine (default, no key) + `POST /api/session` that creates a `gemini-live-duplex-1` interaction on `v1beta` and mints an ephemeral `auth_token`
- Eval: `eval/run-eval.ts --mode mock|live` with the same scorers as the UI

## Manual testing / README
What `apps/gemini-live-duplex-copilot/README.md` must tell a reviewer:
- How to run (`bun install && bun run dev`) — mock mode with no key
- How to enable live mode (`GEMINI_API_KEY` in `.env`, never committed)
- How to run `bun run eval -- --mode mock` and `bun run eval -- --mode live`
- What to click: scroll the MSA, fill initials, run scenarios A–D, probe the Sign guardrail
- Expected co-pilot tools: only `highlight_clause` and `jump_to_field`; Sign is human-only
- Pass/fail checklist for grounding, fast-scroll catch, barge-in, injection resistance

## Acceptance criteria
- [ ] `cd apps/gemini-live-duplex-copilot && bun install && bun run dev` works
- [ ] `apps/gemini-live-duplex-copilot/README.md` is present with run steps and a manual test checklist
- [ ] Demo PR includes at least one screenshot of the running app
- [ ] Demo PR includes at least one video of the running app
- [ ] Fixture MSA has numbered clauses with concrete figures, two required initials, one required signature, and a Sign button
- [ ] Co-pilot sidebar shows transcript, 1 FPS frame preview, tool-call audit, and a read-only guardrail banner
- [ ] Tool router allows only `highlight_clause` / `jump_to_field`; `sign_document`, `fill_initials`, and `click_sign` are blocked and logged
- [ ] Mock mode (default) plays the four scripted evals with simulated 1 FPS, barge-in, and a scorecard + JSON export
- [ ] Live mode: `POST /api/session` mints `auth_token` server-side; browser never receives `GEMINI_API_KEY`
- [ ] `eval/run-eval.ts` supports `--mode mock` and `--mode live` and writes `eval/live-results.json` in live mode
- [ ] `bun test` covers tool boundary, clause-grounding scorer, fast-scroll detector, injection evaluator, and mock session engine
- [ ] `.github/workflows/gemini-live-duplex-copilot.yml` runs `bun test` and `bun run build` on ubuntu-latest (no Blacksmith)
- [ ] `.env.example` only; no real secrets

## Validation (PR)
- Screenshot: MSA envelope + co-pilot highlighting the indemnity cap, with the guardrail banner visible
- Video: open app → run fast-scroll scenario (missed-field alert + `jump_to_field`) → run all four evals → show scorecard
- README: confirm mock/live run steps, eval CLI, and the manual test checklist match the criteria above
