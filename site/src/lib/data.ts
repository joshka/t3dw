// Loads the pipeline's committed JSON (../data) at build time and joins it into what pages render.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

export const DATA = resolve(process.cwd(), "..", "data");
const json = (...p: string[]) => JSON.parse(readFileSync(join(DATA, ...p), "utf8"));

export type Claim = { t: number; text: string; kind: "claim" | "prediction" | "recommendation" };
export type Segment = {
  key: string;
  start: number;
  end: number;
  title: string;
  summary: string;
  kind: string;
  topics: string[];
  things: string[];
  claims: Claim[];
};
export type Point = { t: number | null; lead: string; text: string; detail: string };
export type Digest = { tldr: string; watch: string; summary: string; points: Point[] };
export type Video = {
  id: string;
  title: string;
  url: string;
  date: string;
  duration: number;
  blurb?: string;
  sponsor?: { name: string | null; url: string | null } | null;
  sponsorLinks?: { name: string; url: string | null }[];
  sources?: string[];
  sponsors?: { t: number; name: string; relation: "paid" | "invested" | "reacted-video"; firsthand: boolean; take: string }[];
  editor?: string | null;
  segments: Segment[];
  digest?: Digest;
};
export const CHANNEL_URL = "https://www.youtube.com/@theo";
/** style: "joke" or "mantra" makes the arc a dated list (see DIGEST-RULES.md, Running jokes and mantras). */
export type Topic = { slug: string; title: string; about: string; from?: string[]; style?: "joke" | "mantra"; crown?: string; group?: string };

export const topics: Topic[] = Object.entries(parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")) as Record<string, Omit<Topic, "slug">>).map(
  ([slug, t]) => ({ slug, ...t }),
);

export const videos: Video[] = readdirSync(join(DATA, "segments"))
  .map((f) => {
    const { video, segments, sponsors = [] } = json("segments", f);
    const digestFile = join(DATA, "digests", f);
    const metaFile = join(DATA, "videos", f); // from `pnpm pull`: sponsor, sources, blurb, editor
    return {
      ...video,
      ...(existsSync(metaFile) ? json("videos", f) : {}),
      sponsors,
      segments: segments.map((s: Omit<Segment, "key">) => ({ ...s, key: `${video.id}@${s.start}` })),
      digest: existsSync(digestFile) ? json("digests", f) : undefined,
    };
  })
  .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

const related: Record<string, { key: string; score: number }[]> = existsSync(join(DATA, "related.json")) ? json("related.json") : {};
const byKey = new Map(videos.flatMap((v) => v.segments.map((s) => [s.key, { video: v, segment: s }] as const)));
export const relatedTo = (key: string) => (related[key] ?? []).map((r) => byKey.get(r.key)!).filter(Boolean);

export const isContent = (s: Segment) => !["sponsor", "intro", "outro"].includes(s.kind);

/** Videos that share the most related moments with this one, strongest first. */
export const relatedVideos = (v: Video, n = 6) => {
  const score = new Map<Video, number>();
  for (const s of v.segments) for (const r of related[s.key] ?? []) {
    const other = byKey.get(r.key)?.video;
    if (other && other !== v) score.set(other, (score.get(other) ?? 0) + r.score);
  }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, n).map(([video]) => video);
};

/** The topics a video spends the most time on, longest first. */
export const topTopics = (v: Video, n = 4) => {
  const time = new Map<string, number>();
  for (const s of v.segments.filter(isContent)) for (const t of s.topics) time.set(t, (time.get(t) ?? 0) + s.end - s.start);
  return [...time].sort((a, b) => b[1] - a[1]).slice(0, n).flatMap(([slug]) => topics.find((t) => t.slug === slug) ?? []);
};

/** Every content segment tagged with a topic, oldest video first so arcs read forwards in time. */
export const topicTimeline = (slug: string) => {
  // a derived topic (from: in topics.yaml) gathers its source topics' segments, as pipeline/common.ts inTopic does
  const tags = new Set([slug, ...(topics.find((t) => t.slug === slug)?.from ?? [])]);
  return [...videos].reverse().flatMap((v) => {
    const segs = v.segments.filter((s) => isContent(s) && s.topics.some((t) => tags.has(t)));
    return segs.length ? [{ video: v, segments: segs }] : [];
  });
};

export const fmt = (t: number) => {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
/** A play link: the video's page, with its player starting at that second (see components/Player.astro). */
export const play = (id: string, t: number) => href(`/v/${id}/?t=${t}`);
/** Digest text links moments as youtu.be/<id>?t=<s>; play those on the site too. */
export const playLinks = (html: string) => html.replace(/https:\/\/youtu\.be\/([\w-]{11})\?t=(\d+)/g, (_, id, t) => play(id, Number(t)));
/** "Sep 22", or "Sep 22, 2025" for a year before the latest video's, so dated lists read right across years. `year: false` where the page already shows it. */
export const shortDate = (d: string, { year = d.slice(0, 4) < latestYear } = {}) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year && { year: "numeric" }), timeZone: "UTC" });
const latestYear = videos.reduce((y, v) => (v.date.slice(0, 4) > y ? v.date.slice(0, 4) : y), "");

const base = import.meta.env.BASE_URL.replace(/\/$/, "");
/** Internal link that respects BASE_PATH. */
export const href = (path: string) => `${base}${path}`;

/** Theo's soydev.link URL for a sponsor named in a segment or take ("Vercel (Eve)", "dnsimple", "General Translation"). */
export const sponsorUrl = (v: Video, name: string) => {
  const slug = (x: string) => x.replace(/\W/g, "").toLowerCase();
  // the name may be the sponsor's ("Vercel (Eve)") or a segment title that mentions it ("Sentry sponsor read")
  const n = slug(name);
  return (v.sponsorLinks ?? []).find((l) => l.url && (n.includes(slug(l.name)) || slug(l.name).includes(n)))?.url ?? null;
};

/** "Where things stand" paragraph from `pnpm arcs`. Moment links are written as [Sep 22](videoId@start). */
export type Arc = { text: string; through: { id: string; date: string } };
export const arcFor = (slug: string): (Arc & { style?: string }) | undefined => (existsSync(join(DATA, "arcs", `${slug}.json`)) ? json("arcs", `${slug}.json`) : undefined);
/**
 * Moment links as site links. Labels are written without a year ("Sep 22"), so once an arc spans more than one year
 * a date label gets its year whenever the year changes from the link before it, and on the first link.
 */
export const arcLinks = (text: string) => {
  const link = /\[([A-Z][a-z]{2} \d{1,2})\]\(([\w-]{11})@(\d+)\)/g;
  const year = (id: string) => videoById.get(id)?.date.slice(0, 4);
  const years = new Set([...text.matchAll(link)].map((m) => year(m[2])));
  let prev: string | undefined;
  return text
    .replace(link, (all, label: string, id: string, t: string) => {
      const y = year(id);
      const show = years.size > 1 && y && y !== prev;
      prev = y;
      return `[${show ? `${label}, ${y}` : label}](${id}@${t})`;
    })
    .replace(/\]\(([\w-]{11})@(\d+)\)/g, (_, id, t) => `](${href(`/v/${id}/`)}#t-${t})`);
};

/** Catchphrases from `pnpm phrases`: where each is said (video and second), oldest first. from/to: its supercut clip. */
export type Phrase = { slug: string; label: string; about: string; versus?: string; per?: "video"; hits: { id: string; t: number; from?: number; to?: number }[] };
export const phrases: { videos: number; phrases: Phrase[] } = existsSync(join(DATA, "phrases.json")) ? json("phrases.json") : { videos: 0, phrases: [] };
export const videoById = new Map(videos.map((v) => [v.id, v]));
/** A phrase's supercut clips, oldest first: one for each of its dots on /phrases/, in the same order. */
export const clipsOf = (p: Phrase) => p.hits.flatMap(({ id, t, from, to }) => (from === undefined || to === undefined ? [] : [{ id, t, from, to }]));
/** How many videos a phrase is said in. */
export const videosSaying = (p: Phrase) => new Set(p.hits.map((h) => h.id)).size;
/** A phrase's dots, one a clip, oldest first. Words said many times a video get one a video, stronger the more it's said. */
export const phraseDots = (p: Phrase) => {
  const counts = new Map<string, number>(); // times said, by video
  for (const h of p.hits) counts.set(h.id, (counts.get(h.id) ?? 0) + 1);
  const most = Math.max(...counts.values());
  return clipsOf(p).map(({ id, t }) => {
    const { date, title } = videoById.get(id)!, times = counts.get(id)!;
    return { id, t, date, title, times, month: date.slice(0, 7), shade: p.per === "video" ? 0.3 + 0.7 * Math.sqrt(times / most) : 1 };
  });
};
/** Every month from the oldest video to the newest, as YYYY-MM. */
export const months = (() => {
  const all = videos.map((v) => v.date.slice(0, 7)).sort(), out: string[] = [];
  for (let [y, m] = all[0].split("-").map(Number); ; m === 12 ? (y++, m = 1) : m++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (out.at(-1)! >= all.at(-1)!) return out;
  }
})();

// "Something not quite right?" links open a prefilled GitHub issue. Off with REPO_PUBLIC=0,
// so a fork or a private copy doesn't link to issues it can't take.
export const REPO = "https://github.com/joshka/t3dw";
export const ISSUES = process.env.REPO_PUBLIC !== "0";
export const issueUrl = (v: Video) => {
  const body = [
    `Video: ${v.title} (${v.date})`,
    `YouTube: ${v.url}`,
    `Digest file: data/digests/${v.id}.json`,
    "",
    "Timestamp (m:ss):",
    "",
    "What the digest says:",
    "",
    "What Theo actually says:",
    "",
  ].join("\n");
  return `${REPO}/issues/new?${new URLSearchParams({ title: `Digest fix: ${v.title}`, body })}`;
};

// Links for things Theo mentions (data/links.yaml), matched against segments' `things` by name or alias.
type LinkDef = string | { url: string; aliases?: string[]; match?: string };
// links.yaml is grouped by kind (Group: { Name: def }); _skip lists names deliberately left unlinked.
const linkGroups = (existsSync(join(DATA, "links.yaml")) ? parseYaml(readFileSync(join(DATA, "links.yaml"), "utf8")) : {}) as Record<string, Record<string, LinkDef> | string[]>;
export const mentionGroups = Object.keys(linkGroups).filter((g) => !g.startsWith("_"));
export type Mention = { name: string; url: string; slug: string; group: string };
const linkByName = new Map<string, Mention>();
const linkRules: [RegExp, Mention][] = []; // families (match:), in file order: "Opus 4.6" and "Opus 5.5" are both Opus
for (const group of mentionGroups) for (const [name, def] of Object.entries(linkGroups[group] as Record<string, LinkDef>)) {
  const m = { name, group, url: typeof def === "string" ? def : def.url, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") };
  for (const n of [name, ...(typeof def === "string" ? [] : (def.aliases ?? []))]) linkByName.set(n.toLowerCase(), m);
  if (typeof def !== "string" && def.match) linkRules.push([new RegExp(def.match, "i"), m]);
}
/** A group's id on /mentions/. A lab shares its name with its own row (#openai), so its group is #openai-group. */
export const groupId = (group: string) => {
  const slug = group.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return [...linkByName.values()].some((m) => m.slug === slug) ? `${slug}-group` : slug;
};
/** Linked things in a video's content segments, in order of first mention, each with the segment it first comes up in. */
export const mentionsIn = (v: Video) => {
  const seen = new Map<string, { m: Mention; start: number }>();
  for (const s of v.segments.filter(isContent))
    for (const t of s.things) {
      const m = linkByName.get(t.toLowerCase()) ?? linkRules.find(([re]) => re.test(t))?.[1];
      if (m && !seen.has(m.name)) seen.set(m.name, { m, start: s.start });
    }
  return [...seen.values()];
};
/** Every linked thing with the videos it comes up in (newest first), alphabetical. */
export const mentionIndex = (() => {
  const by = new Map<string, { m: Mention; hits: { v: Video; start: number }[] }>();
  for (const v of videos) for (const { m, start } of mentionsIn(v)) {
    const e = by.get(m.name) ?? { m, hits: [] };
    e.hits.push({ v, start });
    by.set(m.name, e);
  }
  return [...by.values()].sort((a, b) => a.m.name.localeCompare(b.m.name, "en", { sensitivity: "base" }));
})();

// The home feed, split for speed: the newest months render in the page, and each older year is its own static page,
// fetched and appended straight after first paint (so the browser's find still covers everything) or followed as a
// plain link without JS. Those pages live under a hash of everything that shapes them, so they can be cached as
// immutable: a refresh re-fetches only the small home page.
const monthOf = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const feedMonths = [...Map.groupBy(videos, (v) => monthOf(v.date))];
const FIRST_VIDEOS = 30;
let firstCount = 0;
for (let seen = 0; firstCount < feedMonths.length && seen < FIRST_VIDEOS; firstCount++) seen += feedMonths[firstCount][1].length;
export const feedFirst = feedMonths.slice(0, firstCount);
export const feedYears = [...Map.groupBy(feedMonths.slice(firstCount), ([, vs]) => vs[0].date.slice(0, 4))].map(([year, months]) => ({
  year,
  months,
  count: months.reduce((n, [, vs]) => n + vs.length, 0),
}));
const srcFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(join(dir, e.name)) : [join(dir, e.name)]));
const feedHash = createHash("sha256").update(JSON.stringify(videos)).update(JSON.stringify(topics));
const SRC = resolve(process.cwd(), "src");
for (const f of srcFiles(SRC).sort()) feedHash.update(f.slice(SRC.length)).update(readFileSync(f));
export const feedKey = feedHash.digest("hex").slice(0, 12);

/**
 * A `crown:` joke as reigns: each list line whose text bolds a name (**Opus 5.6**) crowns that pick, and the pick holds
 * until the next bolded name. Lines labelled with a time ([23:54]) belong to the date line before them.
 */
export type ArcLine = { label: string; id: string; t: number; date: string; text: string; crowns?: string; held?: number };
export type Reign = { pick: string; id: string; t: number; date: string; days: number; current: boolean };
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const today = new Date().toISOString().slice(0, 10);
export const arcLines = (text: string): ArcLine[] =>
  text.split("\n").flatMap((l) => {
    const m = /^- \[([^\]]+)\]\(([\w-]{11})@(\d+)\)\s*(.*)$/.exec(l);
    const date = m && videoById.get(m[2])?.date;
    return m && date ? [{ label: m[1], id: m[2], t: Number(m[3]), date, text: m[4], crowns: /\*\*(.+?)\.?\*\*/.exec(m[4])?.[1] }] : [];
  });
export const reigns = (lines: ArcLine[]): Reign[] => {
  const out: Reign[] = [];
  for (const l of lines) if (l.crowns && l.crowns !== out.at(-1)?.pick) out.push({ pick: l.crowns, id: l.id, t: l.t, date: l.date, days: 0, current: false });
  out.forEach((r, i) => ((r.days = dayDiff(r.date, out[i + 1]?.date ?? today)), (r.current = i === out.length - 1)));
  return out;
};
