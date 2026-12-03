import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderSound, SOUND_NAMES } from "../tools/gen-sounds.mjs";

const RATE = 48000;
const soundsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "package", "contents", "sounds");
const sha = (a) => createHash("sha256").update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest("hex");

test("has the 11 built-in sounds", () => {
  assert.equal(SOUND_NAMES.length, 11);
  assert.equal(new Set(SOUND_NAMES).size, 11);
});

for (const name of SOUND_NAMES) {
  test(`${name}: renders deterministically`, () => {
    const a = renderSound(name);
    assert.ok(a instanceof Int16Array);
    assert.ok(a.length > 0);
    assert.equal(sha(a), sha(renderSound(name)));
  });

  test(`${name}: duration within 0.1-0.7 s`, () => {
    const d = renderSound(name).length / RATE;
    assert.ok(d >= 0.1 && d <= 0.7, `duration ${d}`);
  });

  test(`${name}: peak at most -6 dBFS`, () => {
    let peak = 0;
    for (const v of renderSound(name)) peak = Math.max(peak, Math.abs(v));
    const db = 20 * Math.log10(peak / 32767);
    assert.ok(db <= -6 + 0.1, `peak ${db} dBFS`);
  });

  test(`${name}: no clicks at edges`, () => {
    const a = renderSound(name);
    for (let i = 0; i < 10; i++) {
      assert.ok(Math.abs(a[i]) <= 330, `start sample ${i}: ${a[i]}`);
      assert.ok(Math.abs(a[a.length - 1 - i]) <= 330, `end sample ${i}: ${a[a.length - 1 - i]}`);
    }
  });

  test(`${name}: wav on disk is valid and matches render`, () => {
    const buf = readFileSync(join(soundsDir, `${name}.wav`));
    const samples = renderSound(name);
    assert.equal(buf.toString("ascii", 0, 4), "RIFF");
    assert.equal(buf.toString("ascii", 8, 12), "WAVE");
    assert.equal(buf.toString("ascii", 12, 16), "fmt ");
    assert.equal(buf.readUInt32LE(16), 16);
    assert.equal(buf.readUInt16LE(20), 1);
    assert.equal(buf.readUInt16LE(22), 1);
    assert.equal(buf.readUInt32LE(24), RATE);
    assert.equal(buf.readUInt32LE(28), RATE * 2);
    assert.equal(buf.readUInt16LE(32), 2);
    assert.equal(buf.readUInt16LE(34), 16);
    assert.equal(buf.toString("ascii", 36, 40), "data");
    assert.equal(buf.readUInt32LE(40), samples.length * 2);
    assert.equal(buf.readUInt32LE(4), 36 + samples.length * 2);
    assert.equal(buf.length, 44 + samples.length * 2);
    const disk = new Int16Array(samples.length);
    for (let i = 0; i < disk.length; i++) disk[i] = buf.readInt16LE(44 + i * 2);
    assert.equal(sha(disk), sha(samples));
  });
}

test("ci-passed is quieter than the others", () => {
  const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  const quiet = rms(renderSound("ci-passed"));
  for (const name of SOUND_NAMES.filter((x) => x !== "ci-passed")) {
    assert.ok(quiet < rms(renderSound(name)), name);
  }
});
