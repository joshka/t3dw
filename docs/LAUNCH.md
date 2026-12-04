# Launch checklist

t3;dw is public (2026-12-03): the repo is public and the Cloudflare Access login is gone. Theo was messaged on 2026-11-20 and didn't reply; PLAN.md decision 4 records going ahead anyway. The About page offers him and sponsors changes or removal.

## Done

- [x] About page (`/about/`), linked from the footer. Its contact is the repo's GitHub issues.
- [x] `wrangler.jsonc`: Workers static assets from `site/dist`, custom domain `t3dw.joshka.net`, the 404 page for missing paths, previews for PR branches.
- [x] OG cards, favicon and touch icon, canonical links, robots.txt, cache headers (`site/public/_headers`).
- [x] Repo public.

## Deploy settings (Cloudflare, Workers Builds)

- Build command `pnpm install && pnpm build`. Deploy command `npx wrangler deploy` for `main`, `npx wrangler preview` for other branches.
- Every push from `pnpm sync` redeploys.

## Still to do

- [ ] Set `REPO_PUBLIC=1` in the Workers Builds environment (the "Something not quite right?" issue link on video pages).
- [ ] When ready for search traffic, set `NOINDEX=0`. Check `curl -s https://t3dw.joshka.net/robots.txt` shows the `Sitemap:` line and the sitemap lists the video pages.
- [ ] After a deploy: a few pages, search, the 404 page (`/v/aaaaaaaaaaa/`), a link pasted into Discord or Slack, and `curl -sI https://t3dw.joshka.net/og/site.png | grep -i cache-control`.
