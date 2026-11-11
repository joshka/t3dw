// Shared paths and transcript helpers for the t3 rants pipeline.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");
export const SUBS = join(ROOT, "cache", "subs");
export const DATA = join(ROOT, "data");
export const SEGMENTS = join(DATA, "segments");
export const CHANNEL = "https://www.youtube.com/@t3dotgg/videos";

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
