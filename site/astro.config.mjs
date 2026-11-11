// @ts-check
import { defineConfig } from "astro/config";
import pagefind from "astro-pagefind";

// SITE_URL and BASE_PATH choose between a subdomain (default) and a subfolder, e.g.
// SITE_URL=https://joshka.net BASE_PATH=/t3rants pnpm build
export default defineConfig({
  site: process.env.SITE_URL ?? "https://t3rants.joshka.net",
  base: process.env.BASE_PATH ?? "/",
  trailingSlash: "ignore",
  // Extra hostnames the dev/preview server answers to, e.g. a machine's Tailscale name: ALLOWED_HOSTS=agents
  server: { allowedHosts: process.env.ALLOWED_HOSTS?.split(",").filter(Boolean) ?? [] },
  integrations: [pagefind()],
});
