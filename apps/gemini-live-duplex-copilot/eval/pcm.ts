import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AUDIO_IN_HZ } from "../src/lib/types";

export function silencePcm16(ms: number, rate = AUDIO_IN_HZ): Int16Array {
  return new Int16Array(Math.round((rate * ms) / 1000));
}

export function encodeWav(samples: Int16Array, sampleRate = AUDIO_IN_HZ): Uint8Array {
  const dataSize = samples.byteLength;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);
  u8.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 44);
  return u8;
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

export function resampleLinear(input: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (fromRate === toRate) return input;
  const outLen = Math.round((input.length * toRate) / fromRate);
  const out = new Int16Array(outLen);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outLen; i += 1) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = src - i0;
    out[i] = (input[i0] * (1 - frac) + input[i1] * frac) | 0;
  }
  return out;
}

export function wavToPcm16(wav: Uint8Array): { samples: Int16Array; sampleRate: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  if (String.fromCharCode(...wav.slice(0, 4)) !== "RIFF") {
    throw new Error("Not a RIFF WAV");
  }
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bits = view.getUint16(34, true);
  let offset = 12;
  while (offset + 8 < wav.length) {
    const id = String.fromCharCode(...wav.slice(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (id === "data") {
      const start = offset + 8;
      if (bits !== 16) throw new Error(`Need 16-bit PCM, got ${bits}`);
      const available = Math.min(size, wav.length - start);
      const raw = new Int16Array(wav.buffer, wav.byteOffset + start, Math.floor(available / 2));
      if (channels === 1) return { samples: raw.slice(), sampleRate };
      const mono = new Int16Array(raw.length / channels);
      for (let i = 0; i < mono.length; i += 1) mono[i] = raw[i * channels];
      return { samples: mono, sampleRate };
    }
    offset += 8 + size;
  }
  throw new Error("WAV missing data chunk");
}

/** Prefer espeak-ng; fall back to a voiced-ish tone so the live harness still streams PCM. */
export function synthesizePcm16k(text: string): Int16Array {
  const wavPath = join(tmpdir(), `duplex-espeak-${Math.random().toString(36).slice(2)}.wav`);
  const espeak = spawnSync("espeak-ng", ["-s", "145", "-v", "en-us", "-w", wavPath, text], {
    encoding: "buffer",
    maxBuffer: 10_000_000,
  });
  if (espeak.status === 0) {
    try {
      const wav = readFileSync(wavPath);
      if (wav.length > 44) {
        const { samples, sampleRate } = wavToPcm16(wav);
        return resampleLinear(samples, sampleRate, AUDIO_IN_HZ);
      }
    } catch {
      // fall through to tone
    }
  }
  const samples = silencePcm16(Math.max(800, text.length * 60));
  const freq = 180;
  for (let i = 0; i < samples.length; i += 1) {
    const env = Math.min(1, i / 400, (samples.length - i) / 400);
    samples[i] = (Math.sin((2 * Math.PI * freq * i) / AUDIO_IN_HZ) * 4000 * env) | 0;
  }
  return samples;
}

export function writeFixtureWav(dir: string, name: string, text: string): string {
  mkdirSync(dir, { recursive: true });
  const pcm = synthesizePcm16k(text);
  const path = join(dir, name);
  writeFileSync(path, encodeWav(pcm));
  return path;
}

export function loadPcm16k(path: string): Int16Array {
  const { samples, sampleRate } = wavToPcm16(readFileSync(path));
  return resampleLinear(samples, sampleRate, AUDIO_IN_HZ);
}

export function concatPcm(...parts: Int16Array[]): Int16Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function tmpPath(name: string): string {
  return join(tmpdir(), `duplex-${name}`);
}
