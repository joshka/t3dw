// Split each transcript into labelled topic segments with Claude, written to data/segments/<id>.json.
//
//   pnpm segment                 every cached transcript that has no segments yet
//   pnpm segment <id> [<id>...]  just these
//   pnpm segment --force <id>    redo even if segments exist
//   pnpm segment --model claude-haiku-5-5 --out cache/compare/sonnet <id>   try another model without touching data/
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DATA, ROOT, SEGMENTS, SUBS, transcriptText, videoInfo, withRetry, writeJson } from "./common.ts";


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

const PROMPT = `You are indexing a transcript of a YouTube video by Theo (t3.gg) so it can be searched and crosslinked.

Split the whole video into segments at real changes of subject. Aim for one segment per 2-3 minutes of video (a 45 minute video has roughly 15-20). Merge neighbouring lines on the same subject; don't split a single argument into several segments. Cover the video end to end with no gaps: each segment's end is the next segment's start. Mark sponsor reads, intros and outros with their kind so they can be skipped.

Sponsors: list each one in "sponsors". Theo's reads often include real experience ("moving our CI to it made builds 4x faster"); capture that in "take" and set firsthand. When he only reads the product's features, say what the read claims and set firsthand false. Only Theo's paid read for this video gets kind "sponsor" and relation "paid". A product he says he invested in or pays for himself is a point segment, listed in "sponsors" with relation "invested". Sponsor reads inside a video he is reacting to are "reacted-video" and are not his sponsors.

Writing rules for titles and summaries:
- Say what he says or shows, with concrete facts and numbers. Don't describe the video ("he discusses", "he talks about").
- No em dashes, no colon setups, no "not X but Y", no filler words.
- Auto-captions garble names. Use the glossary's canonical spellings (e.g. "61 Soul" is GPT-6.1 Sol).
- Numbers matter. Keep each figure attached to the thing it describes; if the transcript is ambiguous about which number goes with which model or plan, leave the numbers out rather than guess.

Glossary of names in these videos:
{glossary}

Topic registry (use these slugs):
{topics}

Video: {title} ({date}, {minutes} minutes)
Transcript, one line per ~20 seconds, [n] is seconds from the start:
{transcript}`;

async function segment(client: Anthropic, model: string, id: string, topics: Record<string, { about: string }>, glossary: string) {
  const info = videoInfo(id);
  const prompt = PROMPT.replace("{topics}", Object.entries(topics).filter(([, t]) => !(t as { from?: string[] }).from).map(([s, t]) => `- ${s}: ${t.about}`).join("\n"))
    .replace("{glossary}", glossary)
    .replace("{title}", info.title)
    .replace("{date}", info.date)
    .replace("{minutes}", String(Math.round(info.duration / 60)))
    .replace("{transcript}", transcriptText(id));
  // The model sometimes returns only the opening segment and stops (TWoS5Nmyoc8 did it twice running). When the
  // segments end well short of the video, send its answer back once with where it stopped and ask for all of it.
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  for (let attempt = 1; ; attempt++) {
    // Streamed so a long segmentation isn't cut off by the non-streaming output cap.
    const message = await withRetry(id, () =>
      client.messages
        .stream({
          model,
          max_tokens: 64000,
          output_config: { effort: "medium", format: zodOutputFormat(Segmentation) },
          messages,
        })
        .finalMessage(),
    );
    if (message.stop_reason !== "end_turn") throw new Error(`${id}: stopped with ${message.stop_reason}`);
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const { segments, sponsors } = Segmentation.parse(JSON.parse(text));
    console.log(`${id} (${model}): ${segments.length} segments, ${message.usage.input_tokens} in / ${message.usage.output_tokens} out`);
    const end = segments.at(-1)?.end ?? 0;
    if (attempt >= 2 || info.duration - end <= 90) return { video: info, model, segments, sponsors };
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
  options: { force: { type: "boolean" }, model: { type: "string", default: "claude-opus-5-5" }, out: { type: "string" } },
});
const outDir = opts.out ? join(ROOT, opts.out) : SEGMENTS;
let ids = positionals;
if (!ids.length) ids = readdirSync(SUBS).filter((f) => f.endsWith(".en.json3")).map((f) => f.split(".")[0]).sort();

const topics = parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8"));
const glossary = readFileSync(join(DATA, "glossary.yaml"), "utf8").replace(/^#.*\n/gm, "");
const client = new Anthropic();
mkdirSync(outDir, { recursive: true });
for (const id of ids) {
  const out = join(outDir, `${id}.json`);
  if (existsSync(out) && !opts.force) continue;
  writeJson(out, await segment(client, opts.model!, id, topics, glossary));
}
