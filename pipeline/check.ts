// Free checks over data/ (no API calls). Errors fail the run; warnings are printed for review.
//   - every file parses and has the expected shape
//   - segments cover each video with no gaps and use known topics
//   - digests follow the shape and mechanical style rules in DIGEST-RULES.md
//   - numbers and quotes in digests appear in the captions (when cache/subs has them)
//
//   pnpm check [<id>...]
//   pnpm check --json [<id>...]   print {errors, warnings} as JSON (used by pnpm sync)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { DATA, inTopic, normalizeTopics, SEGMENTS, SUBS, type TopicDef, transcriptLines } from "./common.ts";

const Video = z.object({ id: z.string(), title: z.string(), date: z.string(), duration: z.number().positive() }).passthrough();
const Segments = z.object({
  video: Video,
  segments: z.array(z.object({ start: z.number(), end: z.number(), title: z.string(), summary: z.string(), kind: z.string(), topics: z.array(z.string()) }).passthrough()).min(1),
});
const Digest = z.object({
  id: z.string(),
  tldr: z.string().min(1),
  watch: z.string(),
  summary: z.string().min(1),
  points: z.array(z.object({ t: z.number().nullable(), lead: z.string().min(1), text: z.string(), detail: z.string() })),
});

const errors: string[] = [];
const warnings: string[] = [];
const err = (id: string, msg: string) => errors.push(`${id}: ${msg}`);
const warn = (id: string, msg: string) => warnings.push(`${id}: ${msg}`);
const read = (...p: string[]) => JSON.parse(readFileSync(join(DATA, ...p), "utf8"));

const topicDefs = parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")) as Record<string, TopicDef>;
const topics = new Set(Object.keys(topicDefs));
const derived = new Set(Object.keys(topicDefs).filter((s) => topicDefs[s].from));
const { values: opts, positionals: args } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" } } });
const ids = args.length ? args : readdirSync(SEGMENTS).map((f) => f.replace(".json", ""));

// Mechanical parts of the "Avoid AI-sounding prose" rules.
const STYLE: [RegExp, string][] = [
  [/—/, "em dash"],
  [/\b(plainly|genuinely|truly|crucially|notably)\b/i, "filler word"],
  [/\b(His verdict|The fix|Result|What made it work|Bottom line|Key takeaway):/, "colon setup"],
  [/\bnot [^.,;]{1,40}, but\b/i, '"not X, but Y"'],
];

/** Style rules apply to our prose, not to Theo's words in quotation marks. */
const unquoted = (s: string) => s.replace(/"[^"]*"|“[^”]*”/g, " ");
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
const norm = (s: string) => s.toLowerCase().replace(/(\d),(\d)/g, "$1$2").replace(/[^a-z0-9$.% ]+/g, " ").replace(/\s+/g, " ");
const UNITS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 };
/** Spoken numbers as digits: "three hundred fifty thousand" becomes "350000". A lone scale word ("thousand") is left alone so "5 thousand" still reads as before. */
function wordsToDigits(s: string): string {
  const word = Object.keys({ ...UNITS, ...SCALES }).join("|");
  return s.replace(new RegExp(`\\b(?:(?:${word})(?: and)? )*(?:${word})\\b`, "g"), (m) => {
    const ws = m.split(" ").filter((w) => w !== "and");
    if (!ws.some((w) => w in UNITS)) return m;
    let total = 0, cur = 0;
    for (const w of ws) {
      if (w in UNITS) cur += UNITS[w];
      else if (w === "hundred") cur = (cur || 1) * 100;
      else (total += (cur || 1) * SCALES[w]), (cur = 0);
    }
    return String(total + cur);
  });
}
/** Ranges with a shared unit: "3 to five grand" becomes "3 grand to five grand", "80 and $100000" becomes "80000 and $100000". "3 plus thousand" drops the "plus". */
const ranges = (s: string) =>
  wordsToDigits(s)
    .replace(/\b(\d+) plus (grand|thousand|million|billion)\b/g, "$1 $2")
    .replace(/\b(\w+) (to|or|and) (\w+) (grand|thousand|k|million|billion|percent)\b/g, "$1 $4 $2 $3 $4")
    .replace(/\b(\d{1,3}) (to|or|and) (\$?)(\d{1,3})(000+)\b/g, "$1$5 $2 $3$4$5");
/** Text with the parts a number check would misread removed: m:ss timestamps and model versions ("GPT-6.1" is "61" in captions). */
const forNumbers = (s: string) =>
  s.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, " ").replace(/\b(Opus|Sonnet|Haiku|Fable|Mythos|GPT-?|Sol|Astra|Terra|Luna|Muse(?: Spark)?|Grok|Gemini(?: \d)?(?: Argon| Carbon)?|Kimi K|GLM|DeepSeek|MiMo|Claude)\s?[\d.]+/gi, " ");
const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Ways auto-captions write a figure: "3.75" as "375", "$0.25" as "25 cents", "$3,000" as "3 grand", "$1.38" as "a dollar and 38 cents", "3.5" as "three and a half". */
function spellings(bare: string): string[] {
  const out = new Set([bare]);
  if (bare.includes(".")) out.add(bare.replace(".", ""));
  if (bare.startsWith("0.")) out.add(bare.slice(1)); // "0.3%" captioned ".3%"
  const cents = bare.match(/^0\.(\d\d?)$/);
  if (cents) out.add(`${Number(cents[1])} cents`);
  const dollars = bare.match(/^(\d+)\.(\d\d)$/);
  if (dollars) out.add(`${dollars[1]} dollars and ${Number(dollars[2])} cents`), out.add(`dollar and ${Number(dollars[2])} cents`);
  const thousands = bare.match(/^(\d{1,3})000$/);
  if (thousands) for (const k of [thousands[1], SMALL[Number(thousands[1])]].filter(Boolean)) out.add(`${k} grand`), out.add(`${k}k`), out.add(`${k} thousand`);
  // "1,000" is usually said "a thousand" or "a grand", "1,000,000" "a million"
  if (bare === "1000") out.add("a thousand"), out.add("a grand");
  const millions = bare.match(/^(\d{1,3})000000$/);
  if (millions) for (const k of [millions[1], SMALL[Number(millions[1])]].filter(Boolean)) out.add(`${k} million`);
  if (bare === "1000000") out.add("a million");
  const half = bare.match(/^(\d)\.5$/);
  if (half) out.add(`${SMALL[Number(half[1])]} and a half`), out.add(`${half[1]} and 1 2`);
  if (bare === "100") out.add("hundred"), out.add("a hundred");
  return [...out];
}
/** Looser spellings that only count near the point, where the unit was said a moment earlier: "15,000" said "15", "$3,700" said "37" (prices in hundreds), "1.5" said "and a half", "12.2" (million) said "12178169". */
function nearSpellings(bare: string, ctx: string): boolean {
  const k = bare.match(/^(\d{1,3})000$/);
  if (k && new RegExp(`\\b${k[1]}\\b`).test(ctx)) return true;
  const h = bare.match(/^(\d\d)00$/);
  if (h && new RegExp(`\\b${h[1]}\\b`).test(ctx)) return true;
  if (/^\d+\.5$/.test(bare) && ctx.includes("and a half")) return true;
  const dec = bare.match(/^\d+\.(\d+)$/);
  if (dec) for (const [m] of ctx.matchAll(/\b\d{4,}\b/g)) for (let e = 3; e < m.length; e++) if ((Number(m) / 10 ** e).toFixed(dec[1].length) === bare) return true;
  return false;
}
/** A year, which only has to appear somewhere in the video: digests put "in 2024" on the point the year explains, wherever it was said. */
const isYear = (bare: string) => /^(19|20)\d\d$/.test(bare);
/** For a figure the captions lack: what they say where it came from (the point's time, or segments that state it), so a hold shows the evidence. */
function saidNear(lines: [number, string][], segs: { start: number; end: number; summary: string; claims?: { text: string }[] }[], n: string, ts: number[]): string {
  const ranges = ts.length ? ts.map((t) => [t - 60, t + 60]) : segs.filter((g) => [g.summary, ...(g.claims ?? []).map((c) => c.text)].some((x) => x.includes(n))).map((g) => [g.start - 20, g.end]);
  const bare = n.replace(/[$,%]/g, "").replace(/\.\d*$/, "");
  const lead = bare.replace(/0{3,}$/, "") || bare;
  const re = new RegExp(`\\b(${[lead, SMALL[Number(lead)]].filter(Boolean).join("|")})\\b`, "i");
  const inRange = lines.filter(([t]) => ranges.some(([a, b]) => t >= a && t <= b));
  // the figure itself, else the nearest amount word (a wrong figure may still have been said as "grand", "percent", ...)
  for (const rx of [re, /\b(grand|thousand|million|billion|percent|dollars?|bucks|cents|k)\b/i])
    for (const [t, text] of inRange) {
      const m = rx.exec(text);
      if (m) return `; captions at ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")} say "…${text.slice(Math.max(0, m.index - 70), m.index + 80).trim()}…"`;
    }
  return "";
}
/** Seconds cited by ?t= links in a point's text, which also count as "near" for its figures. */
const cited = (s: string) => [...s.matchAll(/[?&]t=(\d+)/g)].map((m) => Number(m[1]));

for (const id of ids) {
  // segments
  const seg = Segments.safeParse(read("segments", `${id}.json`));
  if (!seg.success) {
    err(id, `segments: ${seg.error.issues[0].path.join(".")} ${seg.error.issues[0].message}`);
    continue;
  }
  const { video, segments } = seg.data;
  segments.forEach((s, i) => {
    if (i && s.start !== segments[i - 1].end) err(id, `gap or overlap before segment at ${s.start}s`);
    for (const t of s.topics) if (!topics.has(t)) (t.startsWith("new:") ? warn : err)(id, `topic "${t}" not in topics.yaml (segment ${s.start}s)`);
    const norm = normalizeTopics(s.topics);
    if (norm.length !== s.topics.length) warn(id, `segment ${s.start}s has a broad topic beside a narrower one (${s.topics.filter((t) => !norm.includes(t)).join(", ")}); see normalizeTopics in common.ts`);
    for (const t of s.topics) if (derived.has(t)) err(id, `topic "${t}" is derived from other topics and can't be assigned (segment ${s.start}s)`);
  });
  if (Math.abs(segments.at(-1)!.end - video.duration) > 90) warn(id, `segments end at ${segments.at(-1)!.end}s, video is ${video.duration}s`);
  if (!existsSync(join(DATA, "videos", `${id}.json`))) warn(id, "no data/videos entry (run pnpm pull)");
  else if (!read("videos", `${id}.json`).sponsor?.url) warn(id, "no sponsor link found in the description");

  // digest
  if (!existsSync(join(DATA, "digests", `${id}.json`))) {
    warn(id, "no digest");
    continue;
  }
  const dg = Digest.safeParse(read("digests", `${id}.json`));
  if (!dg.success) {
    err(id, `digest: ${dg.error.issues[0].path.join(".")} ${dg.error.issues[0].message}`);
    continue;
  }
  const d = dg.data;
  if (d.tldr.length > 126) warn(id, `one-liner is ${d.tldr.length} chars (aim for about 100; the longest accepted is 126)`);
  if (d.points.length < 5 || d.points.length > 10) warn(id, `${d.points.length} points (guideline is 5-8, up to 10 for a dense video)`);
  for (const p of d.points) if (p.t !== null && (p.t < 0 || p.t > video.duration)) err(id, `point "${plain(p.lead)}" timestamp ${p.t}s is outside the video`);

  const texts: { where: string; text: string; t: number | null; also?: number[] }[] = [
    { where: "one-liner", text: d.tldr, t: null },
    { where: "summary", text: d.summary, t: null },
    ...d.points.map((p) => ({ where: `point "${plain(p.lead)}"`, text: plain(`${p.lead} ${p.text} ${p.detail}`), t: p.t, also: cited(p.detail) })),
  ];
  for (const { where, text } of texts) for (const [re, name] of STYLE) if (re.test(unquoted(text))) warn(id, `${where}: ${name}`);

  // numbers and quotes against the captions
  if (!existsSync(join(SUBS, `${id}.en.json3`))) continue;
  const lines = transcriptLines(id);
  const raw = norm(lines.map((l) => l[1]).join(" ")); // quotes are matched against the words as captioned
  const all = ranges(raw);
  const year = Number(video.date.slice(0, 4));
  const near = (ts: number[]) => ranges(norm(lines.filter(([s]) => ts.some((t) => Math.abs(s - t) <= 240)).map((l) => l[1]).join(" ")));
  for (const { where, text, t, also = [] } of texts) {
    // figures with at least two digits or a decimal ($2.45, 52, 400, 1.8); single digits are too common to check
    for (const n of new Set(forNumbers(text).match(/\$?\d[\d,]*\.?\d*(?=[k%×x\s.,;)]|$)/g) ?? [])) {
      const bare = n.replace(/[$,]/g, "").replace(/\.$/, "");
      const ctx = t === null ? "" : near([t, ...also]);
      if (bare.replace(".", "").length < 2) continue;
      const ways = spellings(bare);
      // "$350k" is the figure 350000
      if (text.includes(`${n}k`)) ways.push(...spellings(String(Number(bare) * 1000)));
      if (t !== null && nearSpellings(bare, ctx)) continue;
      // "last year" or "this year" said in a video from that year: the digest writes the year out
      if (isYear(bare) && ((Number(bare) === year - 1 && all.includes("last year")) || (Number(bare) === year && all.includes("this year")))) continue;
      if (!ways.some((w) => all.includes(w))) warn(id, `${where}: "${n}" not found in captions${saidNear(lines, segments, n, t === null ? [] : [t, ...also])}`);
      else if (t !== null && !isYear(bare) && !ways.some((w) => ctx.includes(w))) warn(id, `${where}: "${n}" is in the captions but not within 4 min of the point`);
    }
    for (const [, q] of text.matchAll(/[“"]([^”"]{12,})[”"]/g)) {
      const words = norm(q).replace(/\.(?!\d)/g, " ").split(" ").filter((w) => w.length > 2);
      const hits = words.filter((w) => raw.includes(w)).length;
      if (!raw.includes(norm(q).trim()) && hits / words.length < 0.85) warn(id, `${where}: quote not found in captions: "${q.slice(0, 60)}"`);
    }
  }
}

// links.yaml: every entry has an https URL, and no name or alias is claimed twice
{
  const groups = parseYaml(readFileSync(join(DATA, "links.yaml"), "utf8")) as Record<string, Record<string, unknown> | string[]>;
  const links: [string, unknown][] = [["_skip", groups._skip ?? []]];
  for (const [g, entries] of Object.entries(groups)) {
    if (g.startsWith("_")) continue;
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) err("links.yaml", `group "${g}" should map names to URLs`);
    else links.push(...Object.entries(entries));
  }
  const owner = new Map<string, string>();
  for (const [name, def] of links) {
    const names = name === "_skip" ? (def as string[]) : [name, ...(typeof def === "object" && def && "aliases" in def ? ((def as { aliases?: string[] }).aliases ?? []) : [])];
    if (name !== "_skip") {
      const url = typeof def === "string" ? def : (def as { url?: string })?.url;
      if (!url || !/^https:\/\/[^\s]+$/.test(url)) err("links.yaml", `${name}: needs an https URL`);
      const match = typeof def === "object" && def && "match" in def ? (def as { match?: string }).match : undefined;
      if (match) try { new RegExp(match, "i"); } catch { err("links.yaml", `${name}: match is not a valid regex`); }
    }
    for (const n of names) {
      const k = n.toLowerCase();
      if (owner.has(k)) err("links.yaml", `"${n}" is listed under both ${owner.get(k)} and ${name}`);
      owner.set(k, name);
    }
  }
}

// arcs: links point at real moments of that topic with the right date, style, figures come from the moments
const ARCS = join(DATA, "arcs");
const Arc = z.object({ slug: z.string(), text: z.string().min(1), through: z.object({ id: z.string(), date: z.string() }), videos: z.record(z.string(), z.string()) });
const allSegs = readdirSync(SEGMENTS).map((f) => read("segments", f) as z.infer<typeof Segments>);
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const mmss = (t: number) => (t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}` : `${Math.floor(t / 60)}`) + `:${String(t % 60).padStart(2, "0")}`;
let arcCount = 0;
for (const f of existsSync(ARCS) ? readdirSync(ARCS) : []) {
  const slug = f.replace(".json", "");
  const where = `arc ${slug}`;
  const parsed = Arc.safeParse(read("arcs", f));
  if (!parsed.success) {
    err(where, `${parsed.error.issues[0].path.join(".")} ${parsed.error.issues[0].message}`);
    continue;
  }
  arcCount++;
  const a = parsed.data;
  if (!topics.has(slug)) err(where, "topic not in topics.yaml");
  const moments = new Map<string, { date: string; text: string }>();
  const match = inTopic(topicDefs, slug);
  for (const { video, segments } of allSegs)
    for (const s of segments)
      if (!["sponsor", "intro", "outro"].includes(s.kind) && match(s))
        moments.set(`${video.id}@${s.start}`, { date: video.date, text: `${s.title} ${s.summary} ${((s as any).claims ?? []).map((c: any) => c.text).join(" ")}` });
  const vids = new Set([...moments.keys()].map((k) => k.split("@")[0]));
  const missing = [...vids].filter((id) => !(id in a.videos));
  if (vids.size < 2) warn(where, `topic has ${vids.size} video; arcs need 2 or more, delete data/arcs/${f}`);
  if (missing.length || Object.keys(a.videos).some((id) => !vids.has(id))) warn(where, `out of date (${missing.length} new videos); run pnpm arcs ${slug}`);
  const links = [...a.text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)];
  if (!links.length) warn(where, "no moment links");
  for (const [, label, key] of links) {
    const m = moments.get(key);
    if (!m) err(where, `link to ${key} is not a moment of this topic`);
    else if (label !== shortDate(m.date) && label !== mmss(Number(key.split("@")[1]))) warn(where, `link "${label}" should be ${shortDate(m.date)} or ${mmss(Number(key.split("@")[1]))}`);
  }
  const text = plain(a.text);
  for (const [re, name] of STYLE) if (re.test(unquoted(text))) warn(where, name);
  const source = norm([...moments.values()].map((m) => m.text).join(" "));
  for (const n of new Set(forNumbers(text.replace(/\b[A-Z][a-z]{2} \d{1,2}\b/g, " ")).match(/\$?\d[\d,]*\.?\d*(?=[k%×x\s.,;)]|$)/g) ?? [])) {
    const bare = n.replace(/[$,]/g, "").replace(/\.$/, "");
    if (bare.replace(".", "").length >= 2 && !spellings(bare).some((w) => source.includes(w))) warn(where, `"${n}" not found in the topic's moments`);
  }
}

if (opts.json) {
  console.log(JSON.stringify({ errors, warnings }));
  process.exit(errors.length ? 1 : 0);
}
for (const w of warnings) console.log(`warn  ${w}`);
for (const e of errors) console.log(`ERROR ${e}`);
console.log(`\n${ids.length} videos, ${arcCount} arcs checked: ${errors.length} errors, ${warnings.length} warnings`);
process.exit(errors.length ? 1 : 0);
