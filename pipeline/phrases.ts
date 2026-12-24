// Find Theo's catchphrases (data/phrases.yaml) in every published video's captions, to data/phrases.json.
// Stores only where each phrase is said (video id and second) and where to cut its supercut clip (from, to: the sentence
// around it), never caption text: the site doesn't publish transcripts.
// No model calls; `pnpm sync` runs it after embed.
//
//   pnpm phrases
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { DATA, SEGMENTS, SUBS, videoInfo, writeJson } from "./common.ts";

type Def = { label: string; about: string; pattern: string; versus?: string; per?: "video" };
const defs = parseYaml(readFileSync(join(DATA, "phrases.yaml"), "utf8")) as Record<string, Def>;
const res = Object.fromEntries(Object.entries(defs).map(([slug, d]) => [slug, new RegExp(d.pattern, "gi")]));

/** The captions as one string, with the time (ms) of each word's first character, so a match can be timed. */
function captions(id: string) {
  const { events } = JSON.parse(readFileSync(join(SUBS, `${id}.en.json3`), "utf8"));
  let text = "";
  const starts: number[] = []; // char index where each word begins
  const times: number[] = [];
  const words: string[] = [];
  for (const e of events)
    for (const s of e.segs ?? []) {
      const w = (s.utf8 ?? "").replace(/\s+/g, " ").trim();
      if (!w) continue;
      if (text) text += " ";
      starts.push(text.length);
      times.push((e.tStartMs ?? 0) + (s.tOffsetMs ?? 0));
      words.push(w);
      text += w;
    }
  const wordAt = (i: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  return { text, words, times, wordAt };
}

const BEFORE = 4000, AFTER = 3000; // how far (ms) a clip looks either way for the sentence's start and end
const sentenceEnd = (w: string) => /[.?!]["”]?$/.test(w);
/**
 * The clip around a match (words first..last), in seconds: back to the word after the previous full stop, forward to the
 * next one. A sentence under 1.5 s ("I was wrong.") takes the one before it too, so the clip says what he was wrong about.
 * Captions time only each word's start, so a word ends where the next begins, or after 700 ms if he pauses. Padding stops
 * short of the neighbouring words, so a clip doesn't open or close on half of one.
 */
function clip({ words, times }: ReturnType<typeof captions>, first: number, last: number, duration: number) {
  const near = (i: number) => i >= 0 && times[first] - times[i] <= BEFORE;
  const back = (a: number) => {
    while (near(a - 1) && !sentenceEnd(words[a - 1])) a--;
    return a;
  };
  const endOf = (i: number) => Math.min(times[i + 1] ?? Infinity, times[i] + 700);
  let a = back(first), b = last;
  while (b < words.length - 1 && !sentenceEnd(words[b]) && times[b + 1] - times[last] <= AFTER) b++;
  if (endOf(b) - times[a] < 1500 && near(a - 1)) a = back(a - 1);
  const from = Math.min(times[a], Math.max(0, times[a] - 250, a ? times[a - 1] + 150 : 0));
  const to = Math.max(times[b] + 200, Math.min(duration * 1000, endOf(b) + 350, (times[b + 1] ?? Infinity) - 30));
  return { from: Math.round(from / 10) / 100, to: Math.round(to / 10) / 100 };
}

const videos = readdirSync(SEGMENTS)
  .map((f) => JSON.parse(readFileSync(join(SEGMENTS, f), "utf8")).video as { id: string; date: string; title: string })
  .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
const hits: Record<string, { id: string; t: number; from?: number; to?: number }[]> = Object.fromEntries(Object.keys(defs).map((s) => [s, []]));
let missing = 0;
for (const v of videos) {
  if (!existsSync(join(SUBS, `${v.id}.en.json3`))) {
    missing++;
    continue;
  }
  const caps = captions(v.id);
  const { duration } = videoInfo(v.id);
  for (const [slug, re] of Object.entries(res)) {
    let last = -60;
    for (const m of caps.text.matchAll(re)) {
      const first = caps.wordAt(m.index!);
      const t = Math.floor((caps.times[first] ?? 0) / 1000);
      if (t - last < 30) continue; // the same phrase twice in a breath counts once
      // words said many times a video (per: video) get one clip a video, like their chips
      const cut = defs[slug].per !== "video" || hits[slug].at(-1)?.id !== v.id;
      hits[slug].push({ id: v.id, t, ...(cut && clip(caps, first, caps.wordAt(m.index! + m[0].length - 1), duration)) });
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
