// List the channel's latest uploads, download captions + metadata for new ones, and write data/videos/<id>.json.
//
//   pnpm pull            latest 10 uploads
//   pnpm pull --limit 70
//   pnpm pull --refresh  rewrite data/videos/ from the cache without downloading
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CHANNEL, DATA, SUBS, videoInfo, writeJson } from "./common.ts";

const { values: opts } = parseArgs({ options: { limit: { type: "string", default: "10" }, refresh: { type: "boolean" } } });
const VIDEOS = join(DATA, "videos");
mkdirSync(SUBS, { recursive: true });
mkdirSync(VIDEOS, { recursive: true });

const ytdlp = (...args: string[]) => execFileSync("yt-dlp", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const cached = (id: string) => existsSync(join(SUBS, `${id}.en.json3`)) && existsSync(join(SUBS, `${id}.info.json`));

let ids: string[];
if (opts.refresh) {
  ids = readdirSync(SUBS).filter((f) => f.endsWith(".info.json")).map((f) => f.split(".")[0]);
} else {
  ids = ytdlp("--flat-playlist", "--playlist-end", opts.limit!, "--print", "id", CHANNEL).trim().split("\n");
  const missing = ids.filter((id) => !cached(id));
  if (missing.length) {
    // Captions can lag a fresh upload; anything still missing is skipped and retried next run.
    try {
      ytdlp("--skip-download", "--write-auto-subs", "--sub-langs", "en", "--sub-format", "json3", "--write-info-json",
        "--no-warnings", "-o", join(SUBS, "%(id)s"), ...missing.map((id) => `https://youtu.be/${id}`));
    } catch (e) {
      console.error(`yt-dlp failed for some videos: ${(e as Error).message.split("\n")[0]}`);
    }
  }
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
  writeJson(join(VIDEOS, `${id}.json`), { ...videoInfo(id), ...fromDescription(info.description ?? "") });
  written++;
}
console.log(`data/videos: wrote ${written} of ${ids.length}`);
