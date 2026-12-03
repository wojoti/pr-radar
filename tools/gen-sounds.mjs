#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 48000;
const PEAK_DB = -6;
const TARGET_RMS_DB = -17;
const ATTACK = 0.005;
const NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function freq(note) {
  const m = /^([A-G])(\d)$/.exec(note);
  const midi = 12 * (Number(m[2]) + 1) + NOTE_INDEX[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function n(note, start, dur, opts = {}) {
  return { f: freq(note), start, dur, ...opts };
}

const CHIME = { wave: "chime", decay: 0.18, sustain: 0.35, release: 0.06 };

const SOUNDS = {
  "ci-failed": {
    notes: [
      n("E5", 0, 0.15, { wave: "triangle", decay: 0.25, sustain: 0.6, release: 0.05 }),
      n("C5", 0.15, 0.15, { wave: "triangle", decay: 0.25, sustain: 0.6, release: 0.05 }),
    ],
  },
  conflict: {
    notes: [
      n("A3", 0, 0.09, { wave: "chime", decay: 0.08, sustain: 0.5, release: 0.03 }),
      n("A3", 0.15, 0.09, { wave: "chime", decay: 0.08, sustain: 0.5, release: 0.03 }),
    ],
  },
  "changes-requested": {
    notes: [
      n("G5", 0, 0.11, { ...CHIME, decay: 0.12 }),
      n("E5", 0.11, 0.11, { ...CHIME, decay: 0.12 }),
      n("C5", 0.22, 0.11, { ...CHIME, decay: 0.12 }),
    ],
  },
  comment: {
    notes: [n("A5", 0, 0.12, { wave: "sine", decay: 0.04, sustain: 0.1, release: 0.05 })],
  },
  approved: {
    notes: [
      n("C5", 0, 0.14, { ...CHIME, decay: 0.2 }),
      n("E5", 0.14, 0.3, { ...CHIME, decay: 0.25, release: 0.15 }),
    ],
  },
  ready: {
    notes: [
      n("C5", 0, 0.12, CHIME),
      n("E5", 0.12, 0.12, CHIME),
      n("G5", 0.24, 0.3, { ...CHIME, decay: 0.25, release: 0.15 }),
    ],
  },
  merged: {
    notes: [
      n("C5", 0, 0.12, CHIME),
      n("E5", 0.12, 0.12, CHIME),
      n("G5", 0.24, 0.12, CHIME),
      n("C6", 0.36, 0.24, { ...CHIME, decay: 0.3, sustain: 0.3, release: 0.18 }),
    ],
  },
  "ci-passed": {
    gainDb: -4,
    notes: [
      n("G5", 0, 0.08, { ...CHIME, decay: 0.1 }),
      n("C6", 0.08, 0.14, { ...CHIME, decay: 0.12, release: 0.08 }),
    ],
  },
  "new-pr": {
    notes: [
      n("D6", 0, 0.07, { wave: "sine", decay: 0.04, sustain: 0.2, release: 0.03 }),
      n("D6", 0.11, 0.07, { wave: "sine", decay: 0.04, sustain: 0.2, release: 0.03 }),
    ],
  },
  closed: {
    notes: [n("C4", 0, 0.2, { wave: "chime", decay: 0.12, sustain: 0.3, release: 0.1 })],
  },
  error: {
    notes: [n("A2", 0, 0.3, { wave: "square", decay: 0.5, sustain: 0.7, release: 0.08, cutoff: 700 })],
  },
};

export const SOUND_NAMES = Object.freeze(Object.keys(SOUNDS));

function oscillator(wave, phase) {
  const x = phase - Math.floor(phase);
  const s = Math.sin(2 * Math.PI * phase);
  switch (wave) {
    case "triangle":
      return 1 - 4 * Math.abs(x - 0.5);
    case "square":
      return x < 0.5 ? 1 : -1;
    case "chime":
      return (s + 0.25 * Math.sin(4 * Math.PI * phase) + 0.08 * Math.sin(6 * Math.PI * phase)) / 1.33;
    default:
      return s;
  }
}

function envelope(t, dur, note) {
  const attack = Math.sin((Math.PI / 2) * Math.min(t / ATTACK, 1)) ** 2;
  const decay = note.sustain + (1 - note.sustain) * Math.exp(-t / note.decay);
  const relStart = dur - note.release;
  let release = 1;
  if (t > relStart) {
    const u = (t - relStart) / note.release;
    release = (Math.exp(-5 * u) - Math.exp(-5)) / (1 - Math.exp(-5));
  }
  return attack * decay * release;
}

function renderNote(note) {
  const count = Math.round(note.dur * RATE);
  const out = new Float64Array(count);
  const alpha = note.cutoff ? 1 - Math.exp((-2 * Math.PI * note.cutoff) / RATE) : 1;
  let lp = 0;
  for (let i = 0; i < count; i++) {
    const t = i / RATE;
    let v = oscillator(note.wave, note.f * t);
    if (note.cutoff) {
      lp += alpha * (v - lp);
      v = lp;
    }
    out[i] = v * envelope(t, note.dur, note);
  }
  return out;
}

export function renderSound(name) {
  const def = SOUNDS[name];
  if (!def) throw new Error(`Unknown sound: ${name}`);
  const total = Math.max(...def.notes.map((x) => x.start + x.dur));
  const buf = new Float64Array(Math.round(total * RATE));
  for (const note of def.notes) {
    const samples = renderNote({ ...note, wave: note.wave ?? "sine" });
    const offset = Math.round(note.start * RATE);
    for (let i = 0; i < samples.length; i++) buf[offset + i] += samples[i];
  }
  let peak = 0;
  let sum = 0;
  for (const v of buf) {
    peak = Math.max(peak, Math.abs(v));
    sum += v * v;
  }
  const rms = Math.sqrt(sum / buf.length);
  const offsetDb = def.gainDb ?? 0;
  const peakGain = Math.pow(10, (PEAK_DB + offsetDb) / 20) / peak;
  const rmsGain = Math.pow(10, (TARGET_RMS_DB + offsetDb) / 20) / rms;
  const gain = Math.min(peakGain, rmsGain);
  const out = new Int16Array(buf.length);
  for (let i = 0; i < buf.length; i++) out[i] = Math.round(buf[i] * gain * 32767);
  return out;
}

export function encodeWav(samples) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(samples[i], 44 + i * 2);
  return buf;
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = resolve(process.argv[2] ?? join(here, "..", "package", "contents", "sounds"));
  mkdirSync(outDir, { recursive: true });
  for (const name of SOUND_NAMES) {
    writeFileSync(join(outDir, `${name}.wav`), encodeWav(renderSound(name)));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
