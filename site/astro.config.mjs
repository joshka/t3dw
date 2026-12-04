// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import pagefind from "astro-pagefind";
import checkCards from "./src/integrations/check-cards.ts";

// SITE_URL and BASE_PATH choose between a subdomain (default) and a subfolder, e.g.
// SITE_URL=https://joshka.net BASE_PATH=/t3dw pnpm build
export default defineConfig({
  site: process.env.SITE_URL ?? "https://t3dw.joshka.net",
  base: process.env.BASE_PATH ?? "/",
  trailingSlash: "ignore",
  // Extra hostnames the dev/preview server answers to, e.g. a machine's Tailscale name: ALLOWED_HOSTS=agents
  server: { allowedHosts: process.env.ALLOWED_HOSTS?.split(",").filter(Boolean) ?? [] },
  // The sitemap only exists once the site may be indexed (NOINDEX=0, docs/LAUNCH.md); robots.txt points at it then.
  integrations: [pagefind(), checkCards(), ...(process.env.NOINDEX === "0" ? [sitemap({ filter: (page) => !/\/404\/?$/.test(page) })] : [])],
});
