// Embed every segment with OpenAI and write the most similar segments from other videos to data/related.json.
// Vectors are cached in cache/index.db (rebuildable, git-ignored), so only new or changed segments are embedded.
//
//   pnpm embed
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import OpenAI from "openai";
import { DATA, ROOT, SEGMENTS, writeJson } from "./common.ts";

const MODEL = "text-embedding-3-small";
const PER_SEGMENT = 5; // related moments kept per segment
const MIN_SCORE = 0.5; // below this, "related" is noise

type Seg = { key: string; video: string; start: number; title: string; text: string; kind: string };

const segs: Seg[] = readdirSync(SEGMENTS).flatMap((f) => {
  const d = JSON.parse(readFileSync(join(SEGMENTS, f), "utf8"));
  return d.segments.map((s: any) => ({
    key: `${d.video.id}@${s.start}`,
    video: d.video.id,
    start: s.start,
    title: s.title,
    kind: s.kind,
    text: `${s.title}. ${s.summary} Things: ${s.things.join(", ")}`,
  }));
});

const db = new DatabaseSync(join(ROOT, "cache", "index.db"));
db.exec("CREATE TABLE IF NOT EXISTS vectors (key TEXT PRIMARY KEY, hash TEXT, model TEXT, vec BLOB)");
const get = db.prepare("SELECT hash, model, vec FROM vectors WHERE key = ?");
const put = db.prepare("INSERT OR REPLACE INTO vectors (key, hash, model, vec) VALUES (?, ?, ?, ?)");

const hash = (s: string) => createHash("sha1").update(s).digest("hex");
const stale = segs.filter((s) => {
  const row = get.get(s.key) as { hash: string; model: string } | undefined;
  return !row || row.hash !== hash(s.text) || row.model !== MODEL;
});

if (stale.length) {
  // OPENAI_API_KEY if set; otherwise the macOS Keychain entry "t3rants-openai"
  const apiKey =
    process.env.OPENAI_API_KEY ??
    execFileSync("security", ["find-generic-password", "-a", process.env.USER!, "-s", "t3rants-openai", "-w"], { encoding: "utf8" }).trim();
  const openai = new OpenAI({ apiKey });
  for (let i = 0; i < stale.length; i += 256) {
    const batch = stale.slice(i, i + 256);
    const res = await openai.embeddings.create({ model: MODEL, input: batch.map((s) => s.text) });
    res.data.forEach((d, j) => put.run(batch[j].key, hash(batch[j].text), MODEL, Buffer.from(new Float32Array(d.embedding).buffer)));
  }
  console.log(`embedded ${stale.length} segments`);
}

// OpenAI embeddings are unit length, so the dot product is the cosine similarity.
const vec = (key: string) => {
  const b = (get.get(key) as { vec: Uint8Array }).vec;
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
};
const dot = (a: Float32Array, b: Float32Array) => a.reduce((sum, x, i) => sum + x * b[i], 0);

const content = segs.filter((s) => !["sponsor", "intro", "outro"].includes(s.kind));
const vecs = new Map(content.map((s) => [s.key, vec(s.key)]));
const related: Record<string, { key: string; score: number }[]> = {};
for (const s of content) {
  related[s.key] = content
    .filter((o) => o.video !== s.video)
    .map((o) => ({ key: o.key, score: Math.round(dot(vecs.get(s.key)!, vecs.get(o.key)!) * 1000) / 1000 }))
    .filter((r) => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, PER_SEGMENT);
}
writeJson(join(DATA, "related.json"), related);
console.log(`related.json: ${Object.values(related).filter((r) => r.length).length} of ${content.length} segments have related moments`);
