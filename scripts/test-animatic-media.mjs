import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { videoRange, captureAnimation, verifyMedia } from "../curation/animatic/scripts/build-media.mjs";
import { infographic } from "../curation/animatic/scripts/infographic.mjs";

test("video ranges keep source speed and reject invalid boundaries", () => {
  assert.deepEqual(videoRange("clip.webm", 4), { path: "clip.webm", start: 0, end: 4 });
  assert.equal(videoRange({ path: "clip.webm", start: 1, end: 2 }, 4).end, 2);
  for (const range of [{ start: -1 }, { start: 3, end: 2 }, { end: 5 }, { start: NaN }, { end: Infinity }]) {
    assert.throws(() => videoRange({ path: "clip.webm", ...range }, 4));
  }
});

test("bars preserve the source proportions and escape text", () => {
  const html = infographic({ type: "bars", title: "<test>", items: [{ label: "A", value: 10 }, { label: "B", value: 20 }] });
  assert.match(html, /width:50%/);
  assert.match(html, /width:100%/);
  assert.match(html, /&lt;test&gt;/);
  assert.throws(() => infographic({ type: "bars", items: [{ label: "A", value: -1 }] }));
  assert.throws(() => infographic({ type: "flow", items: [] }));
});

test("all infographic items finish revealing inside a short animation", () => {
  const html = infographic({ type: "flow", seconds: 1, items: Array.from({ length: 6 }, (_, i) => ({ label: String(i) })) });
  const nodes = Array.from({ length: 11 }, () => ({ style: {} }));
  const window = {};
  runInNewContext(html.match(/<script>([\s\S]*)<\/script>/)[1], { window, document: { querySelectorAll: (selector) => selector === '.node,.arrow' ? nodes : [] } });
  window.renderAnimatic(0);
  assert.equal(nodes[0].style.opacity, 0);
  window.renderAnimatic(.95);
  assert.ok(nodes.every((node) => node.style.opacity === 1));
});

test("custom animation requires a deterministic renderer and propagates page errors", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "animatic-animation-test-"));
  try {
    fs.writeFileSync(path.join(dir, "missing.html"), "<h1>Missing renderer</h1>");
    await assert.rejects(captureAnimation({ html: "missing.html" }, dir, path.join(dir, "missing.mp4"), .1), /renderAnimatic/);
    fs.writeFileSync(path.join(dir, "error.html"), '<script>window.renderAnimatic=()=>{throw new Error("animation failed")}</script>');
    await assert.rejects(captureAnimation({ html: "error.html" }, dir, path.join(dir, "error.mp4"), .1), /animation failed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("mixed-media output preserves motion and detects a frozen replacement", { skip: !process.env.ANIMATIC_TEST_DIR }, () => {
  const dir = process.env.ANIMATIC_TEST_DIR;
  const timeline = JSON.parse(fs.readFileSync(path.join(dir, "build/timeline.json")));
  const out = path.join(dir, "animatic.mp4");
  assert.equal(verifyMedia(out, timeline).samples, timeline.length * 3);
  for (const moment of timeline.filter((m) => ["video", "animation"].includes(m.visual))) {
    const hashes = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-an", "-vf", `select=eq(n\\,${moment.frames[0]})+eq(n\\,${moment.frames[0] + 15})`, "-fps_mode", "vfr", "-f", "framemd5", "-"], { encoding: "utf8" }).split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(",").at(-1).trim());
    assert.equal(hashes.length, 2);
    assert.notEqual(hashes[0], hashes[1], `${moment.visual} was flattened to a still`);
  }
  const moment = timeline.find((m) => m.visual === "video");
  const wrong = { ...moment, segment: timeline[0].segment };
  assert.throws(() => verifyMedia(out, timeline.map((m) => m === moment ? wrong : m)), /source mismatch/);
});
