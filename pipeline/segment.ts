// Split each transcript into labelled topic segments with Claude, written to data/segments/<id>.json.
//
//   pnpm segment                 every cached transcript that has no segments yet
//   pnpm segment <id> [<id>...]  just these
//   pnpm segment --force <id>    redo even if segments exist
//   pnpm segment --batch          through the Message Batches API: half price, results within 24h
//   pnpm segment --model claude-haiku-5-5 --out cache/compare/sonnet <id>   try another model without touching data/
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DATA, ROOT, SEGMENTS, SUBS, transcriptText, videoInfo, withRetry, writeJson, runBatch, prompt as promptFile, normalizeTopics } from "./common.ts";


const Segmentation = z.object({
  segments: z.array(
    z.object({
      start: z.number().int().describe("seconds; the [n] value of the first transcript line in this segment"),
      end: z.number().int().describe("seconds; the start of the next segment, or the video end"),
      title: z.string().describe("what this stretch is about, 3-8 words, literal not catchy"),
      summary: z.string().describe("1-2 plain sentences: what he says or shows here, with concrete facts"),
      kind: z.enum(["point", "tangent", "demo", "sponsor", "intro", "outro", "reaction"]),
      topics: z.array(z.string()).describe("topic slugs from the registry; 'new:<slug>' only if nothing fits"),
      things: z.array(z.string()).describe("named products, companies, people, models; canonical names like 'Opus 5.5'"),
      claims: z.array(
        z.object({
          t: z.number().int().describe("seconds into the video where he says it"),
          text: z.string().describe("the claim or prediction in plain words, one sentence"),
          kind: z.enum(["claim", "prediction", "recommendation"]),
        }),
      ),
    }),
  ),
  sponsors: z
    .array(
      z.object({
        t: z.number().int().describe("seconds where the read or mention starts"),
        name: z.string().describe("canonical sponsor or product name from the glossary"),
        relation: z
          .enum(["paid", "invested", "reacted-video"])
          .describe("paid: this video's sponsor read. invested: he discloses owning a stake. reacted-video: a sponsor inside someone else's video he is reacting to"),
        firsthand: z.boolean().describe("true only if he describes his own use with specifics (what for, results, numbers)"),
        take: z
          .string()
          .describe("one sentence, at most ~25 words. If firsthand: his own experience and concrete claims. Otherwise: what the read claims about the product. No marketing adjectives."),
      }),
    )
    .describe("every sponsor read and every financial disclosure in the video"),
});


function segmentPrompt(id: string, topics: Record<string, { about: string }>, glossary: string) {
  const info = videoInfo(id);
  return promptFile("segment", {
    topics: Object.entries(topics).filter(([, t]) => !(t as { from?: string[] }).from).map(([s, t]) => `- ${s}: ${t.about}`).join("\n"),
    glossary,
    title: info.title,
    date: info.date,
    minutes: String(Math.round(info.duration / 60)),
    transcript: transcriptText(id),
  });
}

const params = (model: string, messages: Anthropic.MessageParam[]) => ({
  model,
  max_tokens: 64000,
  output_config: { effort: "medium" as const, format: zodOutputFormat(Segmentation) },
  messages,
});

async function segment(client: Anthropic, model: string, id: string, topics: Record<string, { about: string }>, glossary: string) {
  const info = videoInfo(id);
  const prompt = segmentPrompt(id, topics, glossary);
  // The model sometimes returns only the opening segment and stops (TWoS5Nmyoc8 did it twice running). When the
  // segments end well short of the video, send its answer back once with where it stopped and ask for all of it.
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  for (let attempt = 1; ; attempt++) {
    // Streamed so a long segmentation isn't cut off by the non-streaming output cap.
    const message = await withRetry(id, () =>
      client.messages
        .stream(params(model, messages))
        .finalMessage(),
    );
    if (message.stop_reason !== "end_turn") throw new Error(`${id}: stopped with ${message.stop_reason}`);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const { segments, sponsors } = Segmentation.parse(JSON.parse(text));
    console.log(`${id} (${model}): ${segments.length} segments, ${message.usage.input_tokens} in / ${message.usage.output_tokens} out`);
    const end = segments.at(-1)?.end ?? 0;
    if (attempt >= 2 || info.duration - end <= 90)
      return { video: info, model, segments: segments.map((s) => ({ ...s, topics: normalizeTopics(s.topics) })), sponsors };
    console.log(`  segments stop at ${end}s of ${info.duration}s; asking for the whole video`);
    messages.push(
      { role: "assistant", content: text },
      {
        role: "user",
        content: `Your segmentation stops at ${end}s, but the transcript runs to ${info.duration}s. Segment the whole video, from 0 to ${info.duration}s, with every segment's end equal to the next one's start. Return the complete segmentation, not only the part after ${end}s.`,
      },
    );
  }
}

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { force: { type: "boolean" }, batch: { type: "boolean" }, model: { type: "string", default: "claude-opus-5-5" }, out: { type: "string" } },
});
const outDir = opts.out ? join(ROOT, opts.out) : SEGMENTS;
let ids = positionals;
if (!ids.length) ids = readdirSync(SUBS).filter((f) => f.endsWith(".en.json3")).map((f) => f.split(".")[0]).sort();

const topics = parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8"));
const glossary = readFileSync(join(DATA, "glossary.yaml"), "utf8").replace(/^#.*\n/gm, "");
const client = new Anthropic();
mkdirSync(outDir, { recursive: true });
ids = ids.filter((id) => opts.force || !existsSync(join(outDir, `${id}.json`)));
if (opts.batch) {
  const requests = ids.map((id) => ({ id, params: params(opts.model!, [{ role: "user", content: segmentPrompt(id, topics, glossary) }]) }));
  await runBatch(client, "segment", requests, async (id, message) => {
    if (message.stop_reason !== "end_turn") throw new Error(`stopped with ${message.stop_reason}`);
    const info = videoInfo(id);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const { segments, sponsors } = Segmentation.parse(JSON.parse(text));
    const end = segments.at(-1)?.end ?? 0;
    console.log(`${id} (${opts.model}, batch): ${segments.length} segments, ${message.usage.input_tokens} in / ${message.usage.output_tokens} out`);
    // stopped well short of the end: redo it live, which asks again for the whole video
    if (info.duration - end > 90) return writeJson(join(outDir, `${id}.json`), await segment(client, opts.model!, id, topics, glossary));
    writeJson(join(outDir, `${id}.json`), { video: info, model: opts.model, segments: segments.map((s) => ({ ...s, topics: normalizeTopics(s.topics) })), sponsors });
  });
} else {
  for (const id of ids) writeJson(join(outDir, `${id}.json`), await segment(client, opts.model!, id, topics, glossary));
}
