// After the build, check that every page's og:image points at a PNG in the output, so a broken
// card route fails `pnpm build` (and with it the build gate in `pnpm sync`) instead of shipping blank previews.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function* htmlFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

export default function checkCards(): AstroIntegration {
  return {
    name: "check-cards",
    hooks: {
      "astro:build:done": ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const base = (process.env.BASE_PATH ?? "/").replace(/\/?$/, "/");
        const problems: string[] = [];
        let pages = 0;
        for (const file of htmlFiles(root)) {
          const page = relative(root, file);
          const m = readFileSync(file, "utf8").match(/<meta property="og:image" content="([^"]+)"/);
          if (!m) continue; // not a Base page (e.g. a redirect)
          pages++;
          const path = new URL(m[1]).pathname;
          const png = join(root, path.startsWith(base) ? path.slice(base.length) : path);
          if (!existsSync(png)) problems.push(`${page}: ${path} is missing`);
          else if (!readFileSync(png).subarray(0, 4).equals(PNG)) problems.push(`${page}: ${path} is not a PNG`);
        }
        if (problems.length) throw new Error(`OG cards:\n${problems.join("\n")}`);
        logger.info(`${pages} pages, every og:image present`);
      },
    },
  };
}
