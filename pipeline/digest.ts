// Write a digest for each segmented video with Claude, to data/digests/<id>.json.
// The prompt is built from DIGEST-RULES.md and the first digests (written in conversation with Josh's feedback), so changing those changes the output.
//
//   pnpm digest                  every segmented video without a digest
//   pnpm digest <id> [<id>...]   just these
//   pnpm digest --force <id>     redo (refuses digests marked reviewed unless named explicitly)
//   pnpm digest --batch          through the Message Batches API: half price, results within 24h
//   pnpm digest --out cache/compare/digest <id>   write elsewhere for comparison
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { DATA, ROOT, SEGMENTS, transcriptText, withRetry, writeJson, runBatch, prompt as promptFile } from "./common.ts";

const DIGESTS = join(DATA, "digests");
const EXAMPLES = ["Hq2c7pww1Ds", "GtJKFhztgdM"]; // style examples: digests shaped by Josh's feedback in the first session

const Digest = z.object({
  tldr: z.string().describe("one sentence, at most ~90 characters: the main outcome or claim"),
  watch: z.string().describe('what to watch, with the range in <b>: "<b>Skim 12:30–20:10</b> for the X", "<b>Watch 6:23–29:35</b>, the Y", or "<b>Skip</b>, Z"'),
  summary: z.string().describe("4-5 short sentences telling what happened, per the Writing rules. Pick the facts that matter; the points carry the rest"),
  points: z
    .array(
      z.object({
        t: z.number().int().describe("seconds where he starts making this point"),
        lead: z.string().describe("2-6 words ending with a period; carries the point alone (e.g. \"Don't use Max for code.\")"),
        text: z.string().describe("at most ~15 words of plain detail after the lead, a fragment without a trailing period"),
        detail: z.string().describe('markdown shown when expanded: at most 2 short sentences or 2-3 bullets, numbers, at most one short quote of his exact words, extra moments as [m:ss](https://youtu.be/ID?t=N); "" if the line is complete'),
      }),
    )
    .describe("Usually 5-8 points (a guideline) in video order. Choose what a skimmer most needs; leave out minor facts"),
});

const rules = readFileSync(join(ROOT, "DIGEST-RULES.md"), "utf8");
const section = (name: string) => rules.match(new RegExp(`## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`))?.[1].trim() ?? "";
const RULES = ["Reader", "Points", "Writing", "Avoid AI-sounding prose"].map((s) => `### ${s}\n${section(s)}`).join("\n\n");

const example = (id: string) => {
  const { video } = JSON.parse(readFileSync(join(SEGMENTS, `${id}.json`), "utf8"));
  const { tldr, watch, summary, points } = JSON.parse(readFileSync(join(DIGESTS, `${id}.json`), "utf8"));
  return `Video: ${video.title} (${video.id})\n${JSON.stringify({ tldr, watch, summary, points }, null, 2)}`;
};


const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: { force: { type: "boolean" }, batch: { type: "boolean" }, model: { type: "string", default: "claude-opus-5-5" }, out: { type: "string" } },
});
const outDir = opts.out ? join(ROOT, opts.out) : DIGESTS;
// newest first, so a backfill fills the site from the top down
const dateOf = (id: string) => JSON.parse(readFileSync(join(SEGMENTS, `${id}.json`), "utf8")).video.date as string;
const ids = (positionals.length ? positionals : readdirSync(SEGMENTS).map((f) => f.replace(".json", ""))).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
const glossary = readFileSync(join(DATA, "glossary.yaml"), "utf8").replace(/^#.*\n/gm, "");
const examples = EXAMPLES.map(example).join("\n\n");
const client = new Anthropic();
mkdirSync(outDir, { recursive: true });

const todo = ids.filter((id) => {
  const out = join(outDir, `${id}.json`);
  if (!existsSync(out)) return true;
  if (!opts.force) return false;
  return !JSON.parse(readFileSync(out, "utf8")).reviewed || positionals.includes(id); // never regenerate reviewed work in bulk
});

function params(id: string) {
  const { video, segments } = JSON.parse(readFileSync(join(SEGMENTS, `${id}.json`), "utf8"));
  const segText = segments
    .map((s: any) => `[${s.start}-${s.end}] ${s.kind}: ${s.title}. ${s.summary}`)
    .join("\n");
  const prompt = promptFile("digest", {
    rules: RULES,
    glossary,
    examples,
    title: video.title,
    id,
    date: video.date,
    minutes: String(Math.round(video.duration / 60)),
    segments: segText,
    transcript: transcriptText(id),
  });
  return {
    model: opts.model!,
    max_tokens: 64000,
    output_config: { effort: "medium" as const, format: zodOutputFormat(Digest) },
    messages: [{ role: "user" as const, content: prompt }],
  };
}

function save(id: string, message: Anthropic.Message) {
  if (message.stop_reason !== "end_turn") throw new Error(`${id}: stopped with ${message.stop_reason}`);
  const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const digest = Digest.parse(JSON.parse(text));
  digest.points.sort((a, b) => a.t - b.t);
  writeJson(join(outDir, `${id}.json`), { id, ...digest, model: opts.model, generated: new Date().toISOString().slice(0, 10), reviewed: false });
  console.log(`${id}: ${digest.points.length} points, ${message.usage.input_tokens} in / ${message.usage.output_tokens} out`);
}

if (opts.batch) await runBatch(client, "digest", todo.map((id) => ({ id, params: params(id) })), save);
else for (const id of todo) save(id, await withRetry(id, () => client.messages.stream(params(id)).finalMessage()));
