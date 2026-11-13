#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { infographic } from "./infographic.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const WIDTH = 1920;
const HEIGHT = 1080;
const FIT = `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=0x111111,setsar=1,fps=${FPS},format=yuv420p`;
const run = (bin, args) => {
  const result = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${bin}: ${result.error?.message ?? result.stderr ?? result.stdout}`);
  if (/^WARN /m.test(result.stderr + result.stdout)) throw new Error(`layout needs attention:\n${result.stderr}\n${result.stdout}`);
  return result.stdout;
};
const ffmpeg = (...args) => run("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args]);
const probe = (file) => JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]));
const positive = (value, label, zero = false) => {
  if (!Number.isFinite(value) || (zero ? value < 0 : value <= 0)) throw new Error(`${label} must be ${zero ? "nonnegative" : "positive"} and finite`);
  return value;
};
const quote = (p) => `'${p.replace(/'/g, "'\\''")}'`;

export function videoRange(input, available) {
  const spec = typeof input === "string" ? { path: input } : input;
  if (!spec || typeof spec.path !== "string") throw new Error("video needs a path");
  const start = positive(spec.start ?? 0, "video.start", true);
  const end = positive(spec.end ?? available, "video.end");
  if (start >= end || end > available + 0.04) throw new Error("video range is outside the source duration");
  return { ...spec, start, end };
}

export async function captureAnimation(animation, dir, out, seconds) {
  const home = process.env.ANIMATIC_HOME ?? path.join(os.homedir(), ".cache/animatic");
  const { chromium } = createRequire(path.join(home, "package.json"))("playwright");
  const browser = await chromium.launch();
  const frames = fs.mkdtempSync(path.join(path.dirname(out), ".animation-"));
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (animation.html) await page.goto(pathToFileURL(path.resolve(dir, animation.html)).href);
    else await page.setContent(infographic({ ...animation, seconds }));
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((img) => img.decode())); });
    if (!await page.evaluate(() => typeof window.renderAnimatic === "function")) throw new Error("animation HTML must define window.renderAnimatic(seconds)");
    const count = Math.max(2, Math.round(seconds * FPS));
    for (let i = 0; i < count; i++) {
      await page.evaluate(async (time) => { await window.renderAnimatic(time); for (const a of document.getAnimations()) { a.pause(); a.currentTime = time * 1000; } }, i / FPS);
      if (errors.length) throw new Error(`animation page: ${errors[0]}`);
      await page.screenshot({ path: path.join(frames, `${String(i).padStart(6, "0")}.png`), animations: "allow" });
    }
    ffmpeg("-framerate", String(FPS), "-i", path.join(frames, "%06d.png"), "-an", "-c:v", "libx264", "-preset", "superfast", "-crf", "18", "-pix_fmt", "yuv420p", out);
  } finally {
    await browser.close();
    fs.rmSync(frames, { recursive: true, force: true });
  }
}

export async function buildMedia(file, flags = []) {
  const source = path.resolve(file);
  const dir = path.dirname(source);
  const entries = JSON.parse(fs.readFileSync(source, "utf8"));
  if (!Array.isArray(entries) || !entries.length) throw new Error("storyboard must be a nonempty array");
  const build = path.join(dir, "build");
  const media = path.join(build, "media");
  fs.mkdirSync(media, { recursive: true });
  let out = path.join(dir, "animatic.mp4");
  const passthrough = [];
  for (let i = 0; i < flags.length; i++) {
    if (["-o", "--out", "--o"].includes(flags[i])) {
      if (!flags[i + 1]) throw new Error(`${flags[i]} requires an output path`);
      out = path.resolve(flags[++i]);
    } else passthrough.push(flags[i]);
  }
  process.stdout.write(run(process.execPath, [path.join(scriptDir, "animatic.mjs"), "setup", ...passthrough]));
  run(process.execPath, [path.join(scriptDir, "animatic.mjs"), "estimate", source, ...passthrough]);
  const normalized = [];
  const visuals = [];
  let previous;
  for (const [i, entry] of entries.entries()) {
    const kinds = ["frame", "html", "image", "video", "animation"].filter((key) => entry[key] !== undefined);
    if (kinds.length > 1) throw new Error(`entry ${i + 1}: choose one visual source`);
    if (entry.seconds !== undefined) positive(entry.seconds, `entry ${i + 1} seconds`);
    if (!kinds.length && previous?.dynamic) throw new Error(`entry ${i + 1}: video and animation moments need their own visual source`);
    const own = kinds.length > 0;
    const visual = own ? { kind: kinds[0], dynamic: ["video", "animation"].includes(kinds[0]) } : previous;
    if (!visual) throw new Error("the first moment needs a visual source");
    const copy = { ...entry };
    for (const key of ["html", "image", "audio"]) if (copy[key]) copy[key] = path.resolve(dir, copy[key]);
    if (copy.audio && copy.seconds !== undefined && Number(probe(copy.audio).format.duration) > copy.seconds) throw new Error(`entry ${i + 1}: seconds truncates recorded narration`);
    if (visual.dynamic) {
      const clip = path.join(media, `${i + 1}-source.mp4`);
      const poster = path.join(media, `${i + 1}-poster.png`);
      if (entry.video !== undefined) {
        const raw = typeof entry.video === "string" ? { path: entry.video } : entry.video;
        const input = path.resolve(dir, raw.path);
        const info = probe(input);
        if (!info.streams.some((s) => s.codec_type === "video")) throw new Error(`entry ${i + 1}: no video stream`);
        const range = videoRange(raw, Number(info.format.duration));
        ffmpeg("-ss", String(range.start), "-i", input, "-t", String(range.end - range.start), "-vf", FIT, "-an", "-c:v", "libx264", "-preset", "superfast", "-crf", "18", clip);
        visual.source = input;
        visual.range = range;
      } else {
        const seconds = positive(entry.animation.seconds ?? 4, "animation.seconds");
        await captureAnimation(entry.animation, dir, clip, seconds);
        visual.source = entry.animation;
      }
      ffmpeg("-i", clip, "-frames:v", "1", poster);
      visual.clip = clip;
      visual.poster = poster;
      copy.image = poster;
      delete copy.video;
      delete copy.animation;
    }
    visuals.push({ ...visual, cut: own });
    normalized.push(copy);
    previous = visual;
  }
  const normalizedFile = path.join(dir, ".animatic-media-storyboard.json");
  try {
    const timedSpeech = normalized.some((entry) => entry.say !== undefined && entry.seconds !== undefined);
    if (timedSpeech) {
      fs.writeFileSync(normalizedFile, JSON.stringify(normalized.map((entry) => {
        const copy = { ...entry };
        if (copy.say !== undefined) delete copy.seconds;
        return copy;
      })));
      run(process.execPath, [path.join(scriptDir, "animatic.mjs"), "build", normalizedFile, ...passthrough, "-o", path.join(build, "layout.mp4")]);
      const natural = JSON.parse(fs.readFileSync(path.join(build, "timeline.json"), "utf8"));
      const gapAt = passthrough.indexOf("--gap");
      const gap = gapAt >= 0 ? Number(passthrough[gapAt + 1]) : .3;
      for (const [i, entry] of normalized.entries()) {
        if (entry.say !== undefined && entry.seconds !== undefined && entry.seconds < natural[i].seconds - gap) throw new Error(`entry ${i + 1}: seconds truncates narration`);
      }
    }
    fs.writeFileSync(normalizedFile, JSON.stringify(normalized));
    console.log("Rendering narration and still-frame layout:");
    process.stdout.write(run(process.execPath, [path.join(scriptDir, "animatic.mjs"), "build", normalizedFile, ...passthrough, "-o", path.join(build, "layout.mp4")]));
  } finally {
    fs.rmSync(normalizedFile, { force: true });
  }
  const timeline = JSON.parse(fs.readFileSync(path.join(build, "timeline.json"), "utf8"));
  const clips = [];
  for (const [i, moment] of timeline.entries()) {
    const visual = visuals[i];
    const count = moment.frames[1] - moment.frames[0];
    const segment = path.join(media, `${i + 1}-segment.mp4`);
    const input = visual.dynamic ? ["-i", visual.clip] : ["-loop", "1", "-framerate", String(FPS), "-i", moment.frame];
    const length = count / FPS;
    const sourceLength = visual.dynamic ? Number(probe(visual.clip).format.duration) : length;
    if (visual.dynamic && sourceLength > length + 1 / FPS) throw new Error(`entry ${i + 1}: clip is ${sourceLength.toFixed(2)}s but the moment is ${length.toFixed(2)}s; trim the clip or extend the narration/hold`);
    ffmpeg(...input, "-vf", `${FIT},tpad=stop_mode=clone:stop_duration=${length}`, "-frames:v", String(count), "-an", "-c:v", "libx264", "-preset", "superfast", "-crf", "18", "-video_track_timescale", "15360", segment);
    clips.push(segment);
    Object.assign(moment, { cut: visual.cut, visual: visual.kind, source: visual.source ?? null, segment });
  }
  const concat = path.join(media, "segments.ffconcat");
  fs.writeFileSync(concat, `ffconcat version 1.0\n${clips.map((clip) => `file ${quote(clip)}\n`).join("")}`);
  ffmpeg("-f", "concat", "-safe", "0", "-i", concat, "-i", path.join(build, "track.wav"), "-map", "0:v:0", "-map", "1:a:0", "-vf", `fps=${FPS},setpts=N/(${FPS}*TB)`, "-frames:v", String(timeline.at(-1).frames[1]), "-c:v", "libx264", "-preset", "superfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out);
  const report = verifyMedia(out, timeline);
  fs.writeFileSync(path.join(build, "timeline.json"), JSON.stringify(timeline, null, 2));
  fs.writeFileSync(path.join(build, "media-verification.json"), JSON.stringify(report, null, 2));
  console.log(`Mixed media verified: ${timeline.length} moments, ${report.samples} source frames matched, ${report.seconds.toFixed(1)}s -> ${out}`);
  return { out, timeline, report };
}

export function verifyMedia(out, timeline) {
  const info = probe(out);
  const video = info.streams.filter((s) => s.codec_type === "video");
  const audio = info.streams.filter((s) => s.codec_type === "audio");
  const frames = timeline.at(-1).frames[1];
  if (video.length !== 1 || audio.length !== 1 || video[0].avg_frame_rate !== `${FPS}/1` || Number(video[0].nb_frames) !== frames) throw new Error("mixed media stream, frame count or frame rate mismatch");
  if (video[0].width !== WIDTH || video[0].height !== HEIGHT || video[0].pix_fmt !== "yuv420p") throw new Error("mixed media dimensions or pixel format mismatch");
  if (Math.abs(Number(info.format.duration) - frames / FPS) > .2) throw new Error("mixed media duration mismatch");
  let samples = 0;
  for (const moment of timeline) {
    const count = moment.frames[1] - moment.frames[0];
    for (const offset of new Set([0, Math.floor(count / 2), count - 1])) {
      const result = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "info", "-i", out, "-i", moment.segment, "-filter_complex", `[0:v]select=eq(n\\,${moment.frames[0] + offset}),setpts=PTS-STARTPTS[a];[1:v]select=eq(n\\,${offset}),setpts=PTS-STARTPTS[b];[a][b]ssim`, "-frames:v", "1", "-f", "null", "-"], { encoding: "utf8" });
      const score = Number(result.stderr.match(/All:([\d.]+)/)?.[1]);
      if (result.status !== 0 || !(score >= .99)) throw new Error(`moment ${moment.n}, frame ${offset}: source mismatch (${score})`);
      samples++;
    }
  }
  return { samples, seconds: Number(info.format.duration), frames, fps: FPS };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!process.argv[2]) throw new Error("usage: build-media.mjs storyboard.json [animatic build flags]");
    await buildMedia(process.argv[2], process.argv.slice(3));
  } catch (error) { console.error(`animatic media: ${error.message}`); process.exitCode = 1; }
}
