// Loads the pipeline's committed JSON (../data) at build time and joins it into what pages render.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

const DATA = resolve(process.cwd(), "..", "data");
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
  segments: Segment[];
  digest?: Digest;
};
export type Topic = { slug: string; title: string; about: string };

export const topics: Topic[] = Object.entries(parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")) as Record<string, Omit<Topic, "slug">>).map(
  ([slug, t]) => ({ slug, ...t }),
);

export const videos: Video[] = readdirSync(join(DATA, "segments"))
  .map((f) => {
    const { video, segments } = json("segments", f);
    const digestFile = join(DATA, "digests", f);
    return {
      ...video,
      segments: segments.map((s: Omit<Segment, "key">) => ({ ...s, key: `${video.id}@${s.start}` })),
      digest: existsSync(digestFile) ? json("digests", f) : undefined,
    };
  })
  .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

const related: Record<string, { key: string; score: number }[]> = existsSync(join(DATA, "related.json")) ? json("related.json") : {};
const byKey = new Map(videos.flatMap((v) => v.segments.map((s) => [s.key, { video: v, segment: s }] as const)));
export const relatedTo = (key: string) => (related[key] ?? []).map((r) => byKey.get(r.key)!).filter(Boolean);

export const isContent = (s: Segment) => !["sponsor", "intro", "outro"].includes(s.kind);

/** Every content segment tagged with a topic, oldest video first so arcs read forwards in time. */
export const topicTimeline = (slug: string) =>
  [...videos].reverse().flatMap((v) => {
    const segs = v.segments.filter((s) => isContent(s) && s.topics.includes(slug));
    return segs.length ? [{ video: v, segments: segs }] : [];
  });

export const fmt = (t: number) => {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
export const yt = (id: string, t: number) => `https://youtu.be/${id}?t=${t}`;
export const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const base = import.meta.env.BASE_URL.replace(/\/$/, "");
/** Internal link that respects BASE_PATH. */
export const href = (path: string) => `${base}${path}`;
