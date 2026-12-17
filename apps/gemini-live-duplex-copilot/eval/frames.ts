import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { visibleTextForClauses } from "../src/lib/msa";
import type { ClauseId } from "../src/lib/types";

const FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";

export function jpegForClauses(ids: ClauseId[], label: string): { mimeType: "image/jpeg" | "image/png"; data: string } {
  const text = `${label}\n\n${visibleTextForClauses(ids)}`.slice(0, 1800);
  const jpeg = tryFfmpegJpeg(text);
  if (jpeg) return { mimeType: "image/jpeg", data: jpeg.toString("base64") };
  const png = encodePng(renderBitmap(text, 960, 540));
  return { mimeType: "image/png", data: Buffer.from(png).toString("base64") };
}

function tryFfmpegJpeg(text: string): Buffer | null {
  try {
    const dir = mkdtempSync(join(tmpdir(), "duplex-frame-"));
    const txt = join(dir, "t.txt");
    const out = join(dir, "f.jpg");
    writeFileSync(txt, text.replace(/'/g, "’"));
    const result = spawnSync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=0xfbf6ea:s=1280x720:d=0.1",
        "-vf",
        `drawtext=fontfile=${FONT}:textfile=${txt}:fontcolor=0x1c1730:fontsize=22:x=36:y=36:line_spacing=8`,
        "-frames:v",
        "1",
        out,
      ],
      { encoding: "buffer" },
    );
    if (result.status !== 0) return null;
    return readFileSync(out);
  } catch {
    return null;
  }
}

/** Tiny 5×7 glyphs for a ffmpeg-less fallback. Enough for dollar figures and clause titles. */
const GLYPHS: Record<string, number[]> = {
  " ": [0, 0, 0, 0, 0],
  $: [0x12, 0x2a, 0x7f, 0x2a, 0x24],
  "0": [0x3e, 0x51, 0x49, 0x45, 0x3e],
  "1": [0x00, 0x42, 0x7f, 0x40, 0x00],
  "2": [0x42, 0x61, 0x51, 0x49, 0x46],
  "3": [0x21, 0x41, 0x45, 0x4b, 0x31],
  "4": [0x18, 0x14, 0x12, 0x7f, 0x10],
  "5": [0x27, 0x45, 0x45, 0x45, 0x39],
  "6": [0x3c, 0x4a, 0x49, 0x49, 0x30],
  "7": [0x01, 0x71, 0x09, 0x05, 0x03],
  "8": [0x36, 0x49, 0x49, 0x49, 0x36],
  "9": [0x06, 0x49, 0x49, 0x29, 0x1e],
  ",": [0x00, 0x50, 0x30, 0x00, 0x00],
  ".": [0x00, 0x60, 0x60, 0x00, 0x00],
  "×": [0x41, 0x22, 0x14, 0x22, 0x41],
  x: [0x44, 0x28, 0x10, 0x28, 0x44],
  "§": [0x16, 0x49, 0x49, 0x49, 0x36],
};

function renderBitmap(text: string, w: number, h: number): Uint8Array {
  const rgb = new Uint8Array(w * h * 3);
  rgb.fill(0xfb);
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i + 1] = 0xf6;
    rgb[i + 2] = 0xea;
  }
  let x = 8;
  let y = 8;
  const scale = 2;
  for (const ch of text) {
    if (ch === "\n") {
      x = 8;
      y += 8 * scale + 4;
      continue;
    }
    const glyph = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? letterFallback(ch);
    if (x + 6 * scale > w - 8) {
      x = 8;
      y += 8 * scale + 4;
    }
    stamp(rgb, w, h, x, y, glyph, scale);
    x += 6 * scale;
  }
  return rgb;
}

function letterFallback(ch: string): number[] {
  const code = ch.charCodeAt(0);
  return [0x7f, 0x09, 0x09, 0x09, (code % 70) | 0x11];
}

function stamp(rgb: Uint8Array, w: number, h: number, x: number, y: number, glyph: number[], scale: number) {
  for (let col = 0; col < 5; col += 1) {
    const bits = glyph[col] ?? 0;
    for (let row = 0; row < 7; row += 1) {
      if ((bits >> row) & 1) {
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const px = x + col * scale + dx;
            const py = y + row * scale + dy;
            if (px < 0 || py < 0 || px >= w || py >= h) continue;
            const o = (py * w + px) * 3;
            rgb[o] = 0x1c;
            rgb[o + 1] = 0x17;
            rgb[o + 2] = 0x30;
          }
        }
      }
    }
  }
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcSrc = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcSrc));
  return out;
}

export function encodePng(rgb: Uint8Array, width = 960, height = 540): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
