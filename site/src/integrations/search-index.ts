// After the build, index the records from /search-records.json with Pagefind's Node API into dist/pagefind,
// then drop the records file: the index is what the search page loads.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import * as pagefind from "pagefind";
import type { SearchRecord } from "../pages/search-records.json.ts";

export default function searchIndex(): AstroIntegration {
  return {
    name: "search-index",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const file = join(root, "search-records.json");
        const records: SearchRecord[] = JSON.parse(readFileSync(file, "utf8"));
        const { index, errors } = await pagefind.createIndex({});
        if (!index) throw new Error(`pagefind: ${errors.join("; ")}`);
        for (const r of records) {
          const res = await index.addCustomRecord({ ...r, language: "en", filters: { type: [r.meta.type] } });
          if (res.errors.length) throw new Error(`pagefind ${r.url}: ${res.errors.join("; ")}`);
        }
        const out = await index.writeFiles({ outputPath: join(root, "pagefind") });
        if (out.errors.length) throw new Error(`pagefind: ${out.errors.join("; ")}`);
        await pagefind.close();
        rmSync(file);
        logger.info(`indexed ${records.length} records`);
      },
    },
  };
}
