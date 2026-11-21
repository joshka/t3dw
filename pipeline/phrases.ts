// Find Theo's catchphrases (data/phrases.yaml) in every published video's captions, to data/phrases.json.
// Stores only where each phrase is said (video id and second), never caption text: the site doesn't publish transcripts.
// No model calls; `pnpm sync` runs it after embed.
//
//   pnpm phrases
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { DATA, SEGMENTS, SUBS, writeJson } from "./common.ts";

type Def = { label: string; about: string; pattern: string; versus?: string; per?: "video" };
const defs = parseYaml(readFileSync(join(DATA, "phrases.yaml"), "utf8")) as Record<string, Def>;
const res = Object.fromEntries(Object.entries(defs).map(([slug, d]) => [slug, new RegExp(d.pattern, "gi")]));

/** The captions as one string, with the time (ms) of each word's first character, so a match can be timed. */
function captions(id: string): { text: string; at: (i: number) => number } {
  const { events } = JSON.parse(readFileSync(join(SUBS, `${id}.en.json3`), "utf8"));
  let text = "";
  const starts: number[] = []; // char index where each word begins
  const times: number[] = [];
  for (const e of events)
    for (const s of e.segs ?? []) {
      const w = (s.utf8 ?? "").replace(/\s+/g, " ").trim();
      if (!w) continue;
      if (text) text += " ";
      starts.push(text.length);
      times.push((e.tStartMs ?? 0) + (s.tOffsetMs ?? 0));
      text += w;
    }
  const at = (i: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return times[lo] ?? 0;
  };
  return { text, at };
}

const videos = readdirSync(SEGMENTS)
  .map((f) => JSON.parse(readFileSync(join(SEGMENTS, f), "utf8")).video as { id: string; date: string; title: string })
  .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
const hits: Record<string, { id: string; t: number }[]> = Object.fromEntries(Object.keys(defs).map((s) => [s, []]));
let missing = 0;
for (const v of videos) {
  if (!existsSync(join(SUBS, `${v.id}.en.json3`))) {
    missing++;
    continue;
  }
  const { text, at } = captions(v.id);
  for (const [slug, re] of Object.entries(res)) {
    let last = -60;
    for (const m of text.matchAll(re)) {
      const t = Math.floor(at(m.index!) / 1000);
      if (t - last < 30) continue; // the same phrase twice in a breath counts once
      hits[slug].push({ id: v.id, t });
      last = t;
    }
  }
}

writeJson(join(DATA, "phrases.json"), {
  videos: videos.length - missing,
  phrases: Object.entries(defs).map(([slug, d]) => ({ slug, ...d, pattern: undefined, hits: hits[slug] })),
});
for (const [slug, h] of Object.entries(hits)) console.log(`${slug}: ${h.length} times in ${new Set(h.map((x) => x.id)).size} videos`);
if (missing) console.log(`${missing} videos have no cached captions and were skipped`);
