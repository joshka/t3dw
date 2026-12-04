// Shared paths and transcript helpers for the t3;dw pipeline.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");

/** A prompt from pipeline/prompts/<name>.md with each {key} filled in once (values aren't scanned again). Throws on a key with no value. */
export function prompt(name: string, vars: Record<string, string> = {}): string {
  const text = readFileSync(join(ROOT, "pipeline", "prompts", `${name}.md`), "utf8").replace(/\n$/, "");
  return text.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`prompts/${name}.md: no value for {${k}}`);
    return vars[k];
  });
}
export const SUBS = join(ROOT, "cache", "subs");
export const DATA = join(ROOT, "data");
export const SEGMENTS = join(DATA, "segments");
// by channel ID: handles change (@t3dotgg became @theo in Nov 2026 and the old one 404s)
export const CHANNEL = "https://www.youtube.com/channel/UCbRP3c757lWg9M-U7TyEkXA/videos";

export type VideoInfo = {
  id: string;
  title: string;
  url: string;
  date: string;
  duration: number;
  chapters: { start: number; title: string }[];
};

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/** Title, upload date, duration and chapters from yt-dlp's info.json. */
export function videoInfo(id: string): VideoInfo {
  const info = readJson(join(SUBS, `${id}.info.json`));
  const d: string = info.upload_date ?? "";
  return {
    id,
    title: info.title,
    url: `https://youtu.be/${id}`,
    date: d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d,
    duration: Math.round(info.duration ?? 0),
    chapters: (info.chapters ?? []).map((c: any) => ({ start: Math.round(c.start_time), title: c.title })),
  };
}

/** Auto-caption text grouped into lines of roughly `every` seconds. */
export function transcriptLines(id: string, every = 20): [number, string][] {
  const { events } = readJson(join(SUBS, `${id}.en.json3`));
  const lines: [number, string][] = [];
  let buf: string[] = [];
  let start: number | null = null;
  for (const e of events) {
    if (!e.segs) continue;
    const text = e.segs.map((s: any) => s.utf8 ?? "").join("").replaceAll("\n", " ").trim();
    if (!text) continue;
    const t = Math.floor(e.tStartMs / 1000);
    start ??= t;
    buf.push(text);
    if (t - start >= every) {
      lines.push([start, buf.join(" ")]);
      buf = [];
      start = null;
    }
  }
  if (buf.length && start !== null) lines.push([start, buf.join(" ")]);
  return lines;
}

export const transcriptText = (id: string) =>
  transcriptLines(id).map(([t, s]) => `[${t}] ${s}`).join("\n");

/** Write via a temp file and rename, so a failed run never leaves a half-written or empty file. */
export function writeJson(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2) + "\n");
  renameSync(`${path}.tmp`, path);
}

/**
 * Retry a model call on transient failures: a dropped stream or connection, overload, rate limit, a 5xx.
 * The SDK retries failed requests, but not a stream cut off mid-response, which is what a network blip looks like.
 * Other 4xx errors (bad request, auth) are thrown at once.
 */
export async function withRetry<T>(label: string, fn: () => Promise<T>, waits = [20, 60, 180]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const status = (e as { status?: number }).status;
      const transient = status === undefined || status === 408 || status === 409 || status === 429 || status >= 500;
      if (!transient || attempt >= waits.length || e instanceof SyntaxError) throw e;
      console.error(`  ${label}: ${(e as Error).message.split("\n")[0]}; retrying in ${waits[attempt]}s`);
      await new Promise((r) => setTimeout(r, waits[attempt] * 1000));
    }
  }
}

/** Lab model topics; a cross-lab comparison carries none of them (it belongs to model-comparisons). */
export const LAB_TOPICS = ["anthropic-models", "openai-models", "google-models", "meta-models", "xai-models", "other-models", "open-weights-and-local", "kimi-models", "deepseek-models", "glm-models"];
/** A broad topic gives way to a narrower one tagged on the same segment: moves, not duplicates (pnpm retag added these later). */
const NARROWER: Record<string, string[]> = {
  harnesses: ["claude-code", "codex", "mcp"],
  "other-models": ["google-models", "meta-models", "xai-models"],
  "open-weights-and-local": ["kimi-models", "deepseek-models", "glm-models"],
};
/** Apply the topic rules to one segment's tags: narrowest topic wins, and a cross-lab comparison drops its lab topics. */
export function normalizeTopics(topics: string[]): string[] {
  let t = topics.filter((x) => !(NARROWER[x] ?? []).some((n) => topics.includes(n)));
  if (t.includes("model-comparisons") && t.filter((x) => LAB_TOPICS.includes(x)).length >= 2) t = t.filter((x) => !LAB_TOPICS.includes(x));
  return t;
}

export type TopicDef = { title: string; about: string; from?: string[]; group?: string };

/** Whether a segment belongs to a topic: tagged with it, or for a derived topic (`from:` in topics.yaml), with any of its sources. */
export function inTopic(topics: Record<string, TopicDef>, slug: string) {
  const tags = new Set([slug, ...(topics[slug]?.from ?? [])]);
  return (s: { topics: string[] }) => s.topics.some((t) => tags.has(t));
}

/**
 * Send requests through the Message Batches API (half price, results within 24h) and hand each result to `onResult`.
 * The batch id is kept in cache/batches/<label>.json until every result is handled, so a run that is stopped picks the
 * same batch up again instead of paying for it twice (requests passed on a resumed run are ignored; rerun for those).
 * A result that errored or expired is reported and skipped: a later run without --batch, or another batch, retries it.
 */
export async function runBatch(
  client: import("@anthropic-ai/sdk").default,
  label: string,
  requests: { id: string; params: import("@anthropic-ai/sdk").default.MessageCreateParamsNonStreaming }[],
  onResult: (id: string, message: import("@anthropic-ai/sdk").default.Message) => Promise<void> | void,
) {
  const { existsSync, mkdirSync, rmSync } = await import("node:fs");
  const dir = join(ROOT, "cache", "batches");
  mkdirSync(dir, { recursive: true });
  const state = join(dir, `${label}.json`);
  let batchId: string;
  if (existsSync(state)) {
    batchId = readJson(state).batchId;
    console.log(`${label}: resuming batch ${batchId}`);
  } else {
    if (!requests.length) return;
    // custom_id allows [a-zA-Z0-9_-]{1,64}, which video ids fit
    const batch = await withRetry(label, () => client.messages.batches.create({ requests: requests.map((r) => ({ custom_id: r.id, params: r.params })) }));
    batchId = batch.id;
    writeJson(state, { batchId, created: new Date().toISOString(), ids: requests.map((r) => r.id) });
    console.log(`${label}: batch ${batchId} with ${requests.length} requests`);
  }
  for (;;) {
    const b = await withRetry(label, () => client.messages.batches.retrieve(batchId));
    const c = b.request_counts;
    console.log(`${label}: ${b.processing_status}, ${c.succeeded} done, ${c.processing} processing, ${c.errored + c.expired + c.canceled} failed`);
    if (b.processing_status === "ended") break;
    await new Promise((r) => setTimeout(r, 60_000));
  }
  let failed = 0;
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== "succeeded") {
      failed++;
      const err = r.result.type === "errored" ? `: ${JSON.stringify(r.result.error.error ?? r.result.error)}` : "";
      console.error(`${r.custom_id}: batch request ${r.result.type}${err}`);
      continue;
    }
    try {
      await onResult(r.custom_id, r.result.message);
    } catch (e) {
      failed++;
      console.error(`${r.custom_id}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  rmSync(state);
  if (failed) console.error(`${label}: ${failed} requests failed; run again to retry them`);
}
