// List the channel's latest uploads, download captions + metadata for new ones, and write data/videos/<id>.json.
//
//   pnpm pull            latest 30 uploads (listing is free; only new and recent videos are downloaded)
//   pnpm pull --limit 70
//   pnpm pull --refresh  rewrite data/videos/ from the cache without downloading
//   pnpm pull --limit 250 --since 2026-01-01   a backfill: listed videos uploaded before --since get no data/videos file
//
// Metadata for uploads from the last week is downloaded again on every run, so title and description edits arrive.
// Captions are never replaced once cached: digests are checked against them.
// Exits 1 when yt-dlp fails and gets nothing, so a broken yt-dlp doesn't look like a quiet week.
// A listed video with no captions 24h after it was first seen prints `NO_CAPTIONS <id> <first seen> <title>` (sync holds it).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CHANNEL, DATA, ROOT, SUBS, videoInfo, writeJson } from "./common.ts";

const { values: opts } = parseArgs({ options: { limit: { type: "string", default: "30" }, refresh: { type: "boolean" }, since: { type: "string" } } });
const VIDEOS = join(DATA, "videos");
const TMP = join(ROOT, "cache", "pull-tmp");
const PENDING = join(ROOT, "cache", "pending-captions.json"); // id -> when it was first listed without captions
const RECENT_DAYS = 7;
const STALE_HOURS = 24;
mkdirSync(SUBS, { recursive: true });
mkdirSync(VIDEOS, { recursive: true });

const ytdlp = (...args: string[]) => execFileSync("yt-dlp", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
/** Like ytdlp, but keeps stderr for the error summary and still shows it. */
const ytdlpTee = (...args: string[]) => {
  const r = spawnSync("yt-dlp", args, { encoding: "utf8", maxBuffer: 64 << 20 });
  process.stderr.write(r.stderr ?? "");
  if (r.status !== 0) throw Object.assign(new Error(r.error ? String(r.error) : `yt-dlp exited ${r.status}`), { stderr: r.stderr });
};
const cached = (id: string) => existsSync(join(SUBS, `${id}.en.json3`)) && existsSync(join(SUBS, `${id}.info.json`));
const uploaded = (id: string) => {
  const d: string = existsSync(join(SUBS, `${id}.info.json`)) ? (JSON.parse(readFileSync(join(SUBS, `${id}.info.json`), "utf8")).upload_date ?? "") : "";
  return d.length === 8 ? Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`) : NaN;
};

let ids: string[];
const titles = new Map<string, string>();
let failed = false;
if (opts.refresh) {
  ids = readdirSync(SUBS).filter((f) => f.endsWith(".info.json")).map((f) => f.split(".")[0]);
} else {
  const listing = ytdlp("--flat-playlist", "--playlist-end", opts.limit!, "--print", "%(id)s\t%(live_status)s\t%(title)s", CHANNEL).trim().split("\n");
  ids = [];
  for (const line of listing) {
    const [id, status, title] = line.split("\t");
    if (status === "is_upcoming") continue; // a scheduled premiere: nothing to fetch yet
    ids.push(id);
    titles.set(id, title);
  }
  const missing = ids.filter((id) => !cached(id));
  const recent = ids.filter((id) => cached(id) && Date.now() - uploaded(id) < RECENT_DAYS * 864e5);
  const want = [...missing, ...recent];
  if (want.length) {
    // into a scratch dir, so a refresh replaces info.json but never the cached captions
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
    let error = "";
    try {
      ytdlpTee("--skip-download", "--write-auto-subs", "--sub-langs", "en", "--sub-format", "json3", "--write-info-json",
        "--no-warnings", "-o", join(TMP, "%(id)s"), ...want.map((id) => `https://youtu.be/${id}`));
    } catch (e) {
      // stderr went to the terminal; give the summary yt-dlp's own last ERROR line, not the command
      const stderr = String((e as { stderr?: string }).stderr ?? "");
      error = stderr.split("\n").filter((l) => l.startsWith("ERROR")).at(-1) ?? (e as Error).message.split("\n")[0];
    }
    let got = 0;
    for (const f of readdirSync(TMP)) {
      const keep = f.endsWith(".info.json") || (f.endsWith(".en.json3") && !existsSync(join(SUBS, f)));
      if (f.endsWith(".info.json")) got++;
      if (keep) renameSync(join(TMP, f), join(SUBS, f));
    }
    rmSync(TMP, { recursive: true, force: true });
    if (error) console.error(`yt-dlp failed for ${got ? "some" : "all"} of ${want.length} videos: ${error}`);
    if (error && !got) failed = true;
  }
  // captions can lag a fresh upload: retry each run, and speak up once a day has passed
  const pending: Record<string, string> = existsSync(PENDING) ? JSON.parse(readFileSync(PENDING, "utf8")) : {};
  const still: Record<string, string> = {};
  for (const id of ids.filter((id) => !cached(id))) {
    still[id] = pending[id] ?? new Date().toISOString();
    if (Date.now() - Date.parse(still[id]) > STALE_HOURS * 36e5) console.log(`NO_CAPTIONS ${id} ${still[id]} ${titles.get(id) ?? ""}`);
  }
  writeJson(PENDING, still);
}

/** Sponsor, sources, blurb and editor credit from Theo's description, which follows the same template on every video. */
function fromDescription(text: string) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const urls = (s: string) => s.match(/https?:\/\/\S+/g) ?? [];
  const i = lines.findIndex((l) => /for sponsoring/i.test(l));
  // "Thank you A & B for sponsoring!" then one link per sponsor, in the same order, before the generic "sponsor me" line.
  const names = i < 0 ? [] : (lines[i].match(/thanks?(?: you)?(?: to)? (.+?) for sponsoring/i)?.[1].trim() ?? "").split(/\s*(?:&|\band\b)\s*/).filter(Boolean);
  const block = i < 0 ? [] : lines.slice(i, lines.findIndex((l, n) => n > i && /sponsor-me|want to sponsor/i.test(l)) >>> 0);
  const links = block.flatMap(urls).filter((u) => !u.includes("sponsor-me"));
  const sponsors = names.map((name, n) => ({ name, url: links[n] ?? null }));
  const sponsor = sponsors[0] ?? null; // kept for older readers; `sponsors` has every one
  const s = lines.findIndex((l) => /^sources?:?$/i.test(l));
  const sources = s < 0 ? [] : lines.slice(s + 1).filter((l, n, all) => all.slice(0, n + 1).every((x) => /^https?:\/\//.test(x))).flatMap(urls);
  return {
    blurb: lines[0] ?? "",
    sponsor,
    sponsorLinks: sponsors,
    sources,
    editor: lines.find((l) => /for the awesome edit/i.test(l))?.match(/@(\w+)/)?.[1] ?? null,
  };
}

let written = 0;
for (const id of ids) {
  if (!cached(id)) {
    console.log(`${id}: no captions yet, will retry`);
    continue;
  }
  const info = JSON.parse(readFileSync(join(SUBS, `${id}.info.json`), "utf8"));
  if (opts.since && videoInfo(id).date < opts.since) continue;
  writeJson(join(VIDEOS, `${id}.json`), { ...videoInfo(id), ...fromDescription(info.description ?? "") });
  written++;
}
console.log(`data/videos: wrote ${written} of ${ids.length}`);
if (failed) process.exit(1);
