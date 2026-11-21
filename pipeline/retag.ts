// Tag existing segments with topics added to data/topics.yaml after they were segmented.
// Re-segmenting would cost a full transcript read per video; this reads only each video's segment titles and
// summaries and may only add the named topics, never remove or change anything else.
//
//   pnpm retag <slug> [<slug>...]             every video in data/segments
//   pnpm retag <slug>... -- <id> [<id>...]    just these videos
//   pnpm retag --dry <slug>...                show what would be added, write nothing
//
// Changed segments change the arc hashes, so the next `pnpm arcs` rebuilds the topics involved.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DATA, SEGMENTS, type TopicDef, withRetry, writeJson, prompt as promptFile, normalizeTopics } from "./common.ts";

const NON_CONTENT = ["sponsor", "intro", "outro"];
const CONCURRENCY = 6;

const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const { values: opts, positionals: slugs } = parseArgs({
  args: dash < 0 ? argv : argv.slice(0, dash),
  allowPositionals: true,
  options: { dry: { type: "boolean" }, model: { type: "string", default: "claude-opus-5-5" } },
});
const onlyIds = dash < 0 ? null : argv.slice(dash + 1);

const topics = parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")) as Record<string, TopicDef>;
if (!slugs.length) throw new Error("name the topics to tag: pnpm retag <slug>...");
for (const s of slugs) {
  if (!topics[s]) throw new Error(`unknown topic ${s}`);
  if (topics[s].from) throw new Error(`${s} is derived (from: in topics.yaml) and is never assigned`);
}

const Tags = z.object({
  tags: z.array(z.object({ start: z.number().int().describe("the segment's start, as given"), topics: z.array(z.enum(slugs as [string, ...string[]])) })),
});

const INTRO = promptFile("retag", { topics: slugs.map((s) => `- ${s}: ${topics[s].about}`).join("\n") });

const client = new Anthropic();
const files = readdirSync(SEGMENTS).filter((f) => !onlyIds || onlyIds.includes(f.replace(/\.json$/, "")));
let added = 0;
let cost = 0;

async function retag(f: string) {
  const path = join(SEGMENTS, f);
  const doc = JSON.parse(readFileSync(path, "utf8"));
  const content = doc.segments.filter((s: any) => !NON_CONTENT.includes(s.kind));
  if (!content.length) return;
  const list = content.map((s: any) => `[${s.start}] ${s.title}. ${s.summary} (topics: ${s.topics.join(", ") || "none"})`).join("\n");
  const message = await withRetry(doc.video.id, () =>
    client.messages
      .stream({
        model: opts.model!,
        max_tokens: 16000,
        output_config: { effort: "medium", format: zodOutputFormat(Tags) },
        messages: [{ role: "user", content: `${INTRO}\n\nVideo: ${doc.video.title} (${doc.video.date})\n\n${list}` }],
      })
      .finalMessage(),
  );
  if (message.stop_reason !== "end_turn") throw new Error(`${doc.video.id}: stopped with ${message.stop_reason}`);
  const { tags } = Tags.parse(JSON.parse(message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")));
  cost += (message.usage.input_tokens * 4 + message.usage.output_tokens * 20) / 1e6;
  const notes: string[] = [];
  for (const { start, topics: add } of tags) {
    const seg = content.find((s: any) => s.start === start);
    if (!seg) continue; // a start the model made up
    const fresh = add.filter((t) => !seg.topics.includes(t));
    if (!fresh.length) continue;
    seg.topics = normalizeTopics([...seg.topics, ...fresh]); // a narrower tag replaces the broad one
    added += fresh.length;
    notes.push(`  ${start}s ${seg.title}: +${fresh.join(", +")}`);
  }
  if (notes.length) console.log(`${doc.video.id} ${doc.video.date} ${doc.video.title}\n${notes.join("\n")}`);
  if (notes.length && !opts.dry) writeJson(path, doc);
}

// a few at a time: each request is small, and one at a time would take an hour over the archive
const queue = [...files];
const failed: string[] = [];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      try {
        await retag(f);
      } catch (e) {
        failed.push(`${f}: ${(e as Error).message.split("\n")[0]}`);
      }
    }
  }),
);
console.log(`\n${files.length} videos, ${added} topic tags ${opts.dry ? "would be " : ""}added, $${cost.toFixed(2)}`);
if (failed.length) {
  console.error(`error: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
