// One-off: convert the first-session prototype digest (written by Claude in conversation) (markdown + inline HTML) into data/digests/<id>.json.
// Future digests are generated straight to JSON; this only carries over the first 10.
//
//   node pipeline/import-digest.ts prototype/2026-11-10-theo-last10.md
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, writeJson } from "./common.ts";

const src = readFileSync(process.argv[2], "utf8");
const dir = join(DATA, "digests");
mkdirSync(dir, { recursive: true });

const tag = (block: string, cls: string) => block.match(new RegExp(`<p class="${cls}">([\\s\\S]*?)</p>`))?.[1].trim() ?? "";

for (const block of src.split(/^## /m).slice(1)) {
  const id = block.match(/youtu\.be\/([\w-]{11})/)![1];
  const points = [...block.matchAll(/<details><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, summary, body]) => {
    const t = summary.match(/\?t=(\d+)/);
    return {
      t: t ? Number(t[1]) : null,
      lead: summary.match(/<b>([\s\S]*?)<\/b>/)?.[1].trim() ?? "",
      text: summary.replace(/<b>[\s\S]*?<\/b>/, "").replace(/<a class="ts"[\s\S]*?<\/a>/, "").trim(),
      detail: body.trim(), // markdown
    };
  });
  writeJson(join(dir, `${id}.json`), {
    id,
    tldr: tag(block, "tldr"),
    watch: tag(block, "meta").replace(/^[^·]*·[^·]*·\s*/, ""), // drop length and date, kept in segments' video info
    summary: tag(block, "gist"),
    points,
  });
  console.log(id, points.length, "points");
}
