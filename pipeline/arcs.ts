// Write a "where things stand" paragraph for each topic, to data/arcs/<slug>.json.
// Built from the topic's content segments (summaries and claims) in date order, oldest to newest.
// Each arc records the videos it includes (with a hash of their segments) and the latest one.
// A video newer than the latest is appended to the existing paragraph; anything else
// (an older video, a removed or re-segmented one) rebuilds the topic from the start.
// Topics from a single video get no arc; the video's digest already covers them.
//
//   pnpm arcs                    every topic that needs it
//   pnpm arcs <slug> [<slug>...] just these
//   pnpm arcs --force <slug>     rebuild from scratch
//   pnpm arcs --dry              show what would run, no API calls
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DATA, inTopic, ROOT, SEGMENTS, type TopicDef, withRetry, writeJson, prompt as promptFile } from "./common.ts";

export const ARCS = join(DATA, "arcs");
const NON_CONTENT = ["sponsor", "intro", "outro"];
export const MIN_VIDEOS = 2; // a one-video topic's arc would repeat that video's digest

const Arc = z.object({
  text: z
    .string()
    .describe("one paragraph of 4-7 short sentences, oldest to newest, ending with where things stand now; cite moments as [Mon D](videoId@start)"),
});

const rules = readFileSync(join(ROOT, "DIGEST-RULES.md"), "utf8");
const section = (name: string) => rules.match(new RegExp(`## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`))?.[1].trim() ?? "";
const RULES = ["Writing", "Avoid AI-sounding prose"].map((s) => `### ${s}\n${section(s)}`).join("\n\n");
const glossary = readFileSync(join(DATA, "glossary.yaml"), "utf8").replace(/^#.*\n/gm, "");

const INTRO = promptFile("arc", { rules: RULES, glossary });

// List styles (style: in topics.yaml): a dated list instead of the paragraph, for a running joke or a mantra.
const LINKS = promptFile("arc-links", { glossary });
const STYLES: Record<string, { intro: string; shape: string; append: string }> = {
  joke: {
    intro: promptFile("arc-joke", { rules: RULES, links: LINKS }),
    shape: "a markdown list, oldest first: an optional one-line setup, then '- [Mon D](videoId@start) …' lines, ending with his current position",
    append: "Add lines for the newer moments that move the joke along (a new pick, a reversal, a restated pick worth a beat), keep the earlier lines as they are, and rewrite only the last line so it states his current position.",
  },
  mantra: {
    intro: promptFile("arc-mantra", { rules: RULES, links: LINKS }),
    shape: "one plain line stating the principle, then a markdown list, oldest first, of '- [Mon D](videoId@start) …' lines",
    append: "Add lines for the newer moments where he says it again, and keep the earlier lines as they are.",
  },
};

type Seg = { start: number; title: string; summary: string; kind: string; topics: string[]; claims?: { t: number; text: string; kind: string }[] };
type Video = { id: string; title: string; date: string };
type Entry = { video: Video; segments: Seg[] };

const topics = parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")) as Record<string, TopicDef & { style?: string; crown?: string }>;
for (const [s, t] of Object.entries(topics)) if (t.style && !STYLES[t.style]) throw new Error(`${s}: unknown style ${t.style} (topics.yaml)`);
const all: { video: Video; segments: Seg[] }[] = readdirSync(SEGMENTS).map((f) => JSON.parse(readFileSync(join(SEGMENTS, f), "utf8")));

/** A topic's content segments per video, oldest first (same order and filter as the site's topicTimeline). */
export function timeline(slug: string): Entry[] {
  const match = inTopic(topics, slug);
  return all
    .map(({ video, segments }) => ({ video, segments: segments.filter((s) => !NON_CONTENT.includes(s.kind) && match(s)) }))
    .filter((e) => e.segments.length)
    .sort((a, b) => a.video.date.localeCompare(b.video.date) || a.video.id.localeCompare(b.video.id));
}

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const momentsText = (entries: Entry[]) =>
  entries
    .map(({ video, segments }) =>
      [
        `## ${shortDate(video.date)} ${video.date.slice(0, 4)}: ${video.title}`,
        ...segments.map((s) =>
          [`[${video.id}@${s.start}] ${s.title}. ${s.summary}`, ...(s.claims ?? []).map((c) => `  - ${c.kind}: ${c.text}`)].join("\n"),
        ),
      ].join("\n"),
    )
    .join("\n\n");
const hash = (e: Entry) => createHash("sha256").update(momentsText([e])).digest("hex").slice(0, 12);

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { force: { type: "boolean" }, dry: { type: "boolean" }, model: { type: "string", default: "claude-opus-5-5" } },
});
const slugs = positionals.length ? positionals : Object.keys(topics);
for (const s of slugs) if (!topics[s]) throw new Error(`unknown topic ${s}`);
const client = new Anthropic();
mkdirSync(ARCS, { recursive: true });
let cost = 0;
const failed: string[] = [];

for (const slug of slugs) {
  const entries = timeline(slug);
  if (entries.length < MIN_VIDEOS) continue;
  const out = join(ARCS, `${slug}.json`);
  const prev = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null;
  const hashes = Object.fromEntries(entries.map((e) => [e.video.id, hash(e)]));

  // decide: skip, append the newer videos, or rebuild in order
  let mode: "build" | "append" | "skip" = "build";
  let fresh = entries;
  if (prev && !opts.force) {
    const added = entries.filter((e) => !(e.video.id in prev.videos));
    const changed = Object.keys(prev.videos).some((id) => hashes[id] !== prev.videos[id]); // removed or re-segmented
    const restyled = (prev.style ?? null) !== (topics[slug].style ?? null); // a new style rewrites from the start
    if (!added.length && !changed && !restyled) mode = "skip";
    else if (restyled) mode = "build";
    else if (!changed && !restyled && added.every((e) => e.video.date >= prev.through.date)) (mode = "append"), (fresh = added);
  }
  if (mode === "skip") continue;
  console.log(`${slug}: ${mode} (${fresh.length} of ${entries.length} videos)`);
  if (opts.dry) continue;

  const topic = topics[slug];
  const style = topic.style ? STYLES[topic.style] : null;
  const schema = style ? z.object({ text: z.string().describe(style.shape) }) : Arc;
  const crown = topic.crown ? `\n\nThis page tracks his pick for ${topic.crown}. In a line where he crowns a new one, bold its name once, as he says it (**Opus 5.6**); a split or no pick at all may be bolded as the pick (**Both**, **All of them.**). Bold nothing else, and nothing in a line that only repeats, drops or doubts the current pick, so the bold names mark exactly when the pick changes.` : "";
  const intro = style ? style.intro + crown : INTRO;
  const task = style
    ? mode === "build"
      ? `Topic: ${topic.title}. ${topic.about}\n\nMoments, oldest first. [videoId@start] is the moment key:\n\n${momentsText(entries)}\n\nWrite the page.`
      : `Topic: ${topic.title}. ${topic.about}\n\nThe current page, written through ${prev.through.date}:\n\n${prev.text}\n\nNewer moments, oldest first. [videoId@start] is the moment key:\n\n${momentsText(fresh)}\n\n${style.append}`
    : mode === "build"
      ? `Topic: ${topic.title}. ${topic.about}\n\nMoments, oldest first. [videoId@start] is the moment key:\n\n${momentsText(entries)}\n\nWrite the paragraph.`
      : `Topic: ${topic.title}. ${topic.about}\n\nThe current paragraph, written through ${prev.through.date}:\n\n${prev.text}\n\nNewer moments, oldest first. [videoId@start] is the moment key:\n\n${momentsText(fresh)}\n\nRewrite the paragraph so it takes in the newer moments and ends with where things stand now. Keep what still holds, with its citations; shorten older parts if needed to stay within 7 sentences.`;
  // one topic failing (after retries) shouldn't cost the others their update; the exit code still reports it
  let message;
  try {
    message = await withRetry(slug, () =>
      client.messages
        .stream({
          model: opts.model!,
          max_tokens: 32000,
          output_config: { effort: "medium", format: zodOutputFormat(schema) },
          messages: [{ role: "user", content: `${intro}\n\n${task}` }],
        })
        .finalMessage(),
    );
    if (message.stop_reason !== "end_turn") throw new Error(`stopped with ${message.stop_reason}`);
  } catch (e) {
    failed.push(`${slug}: ${(e as Error).message.split("\n")[0]}`);
    console.error(`  error: ${failed.at(-1)}`);
    continue;
  }
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const arc = schema.parse(JSON.parse(text));
  const latest = entries.at(-1)!.video;
  writeJson(out, {
    slug,
    ...(topic.style ? { style: topic.style } : {}),
    text: arc.text,
    through: { id: latest.id, date: latest.date },
    videos: hashes,
    model: opts.model,
    generated: new Date().toISOString().slice(0, 10),
  });
  const { input_tokens: i, output_tokens: o } = message.usage;
  cost += (i * 4 + o * 20) / 1e6; // Opus 5.5 list price per token
  console.log(`  ${i} in / ${o} out, $${((i * 4 + o * 20) / 1e6).toFixed(3)}`);
}
if (cost) console.log(`total ${cost.toFixed(2)}`);
if (failed.length) {
  console.error(`error: ${failed.length} topic${failed.length > 1 ? "s" : ""} failed: ${failed.join("; ")}`);
  process.exit(1);
}
