// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import searchIndex from "./src/integrations/search-index.ts";
import checkCards from "./src/integrations/check-cards.ts";

// SITE_URL and BASE_PATH choose between a subdomain (default) and a subfolder, e.g.
// SITE_URL=https://joshka.net BASE_PATH=/t3dw pnpm build
export default defineConfig({
  site: process.env.SITE_URL ?? "https://t3dw.joshka.net",
  base: process.env.BASE_PATH ?? "/",
  trailingSlash: "ignore",
  // Extra hostnames the dev/preview server answers to, e.g. a machine's Tailscale name: ALLOWED_HOSTS=agents
  server: { allowedHosts: process.env.ALLOWED_HOSTS?.split(",").filter(Boolean) ?? [] },
  // NOINDEX=1 (a private copy) builds no sitemap; robots.txt points at it otherwise.
  integrations: [searchIndex(), checkCards(), ...(process.env.NOINDEX !== "1" ? [sitemap({ filter: (page) => !/\/404\/?$|\/feed\//.test(page) })] : [])],
});
