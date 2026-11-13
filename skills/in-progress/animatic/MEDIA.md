# Choose the visual that proves the point

Use actual screenshots for static content, short recordings of the actual app for UX interactions, and animated infographics for relationships, sequence or quantitative change. Mix these in the narrated storyboard. Keep static content still when movement adds no information.

## Screenshots and interaction recordings

Capture the app with the host's browser or device tools. T3 browser work uses preview screenshots and recording tools; native mobile apps use the device tools. Inspect each screenshot and the beginning, action and result of each clip before writing narration. Keep real content readable. A clip should show one interaction and its outcome.

```json
[
  { "say": "Die Übersicht zeigt den aktuellen Zustand.", "image": "screenshots/overview.png" },
  { "say": "Nach dem Öffnen bleibt die Auswahl sichtbar.", "video": { "path": "recordings/panel.webm", "start": 1.2, "end": 4.0 } }
]
```

`video` also accepts a path string. Clips play once at original speed. A short clip holds its final frame until narration ends. A clip longer than its moment fails: trim it deliberately or extend the narration/hold. Clip audio is replaced by narration. Each moving moment needs its own source; implicit Reveals cannot restart a clip.

Label generated replicas and mockups as demonstrations; they are not evidence that the actual app works. When live capture is unavailable, report the gap instead of inventing a screenshot or recording.

## Infographics

Compare sourced values with bars, reveal steps with a flow, or use custom deterministic HTML for another relationship. Narrate reveals in their visual order. Motion explains the comparison, cause or transition; avoid ornamental camera movement.

```json
{ "say": "Die Anfrage durchläuft Eingang, Prüfung und Antwort.", "animation": {
  "type": "flow", "title": "Anfrage verarbeiten", "seconds": 3,
  "items": [{"label":"Eingang"},{"label":"Prüfung"},{"label":"Antwort"}]
} }
```

`bars` uses `items: [{label, value}]` with finite nonnegative values and optional `unit`. `flow` uses `items: [{label, detail?}]`. Both accept `title`, `source` caption, and `seconds` (default 4), with at most six items. Use sourced facts and values; label illustrative data. Bars share a zero baseline and proportional widths.

For custom artwork use `animation: {html: "graphics/process.html", seconds: 4}`. The page defines `window.renderAnimatic(seconds)`, setting the entire frame deterministically at the requested time; it may return a Promise. Render at 1920×1080 with readable labels. Every frame is sampled at 30 fps; browser animations are paused at that time and page errors stop the build. Avoid real-time timers, random layouts and network dependencies.

## Build and inspect

Use `node <skill>/scripts/build-media.mjs storyboard.json --target 90 <configured flags>`. It reuses the existing renderer and speech pipeline, then combines stills, clips and animations with that narration track. Inputs are letterboxed without stretching; paths are relative to the storyboard.

Check `sheet.png` for layout and first/middle/last frames of dynamic moments in `build/media/`. Watch the video for narration alignment, legibility and pacing. Machine verification checks streams, 30 fps, total duration and first/middle/last frames against each source segment, rather than its static poster. `build/timeline.json` records visual kinds and sources; `build/media-verification.json` records final checks. Assembly verification does not establish source accuracy or app correctness.
