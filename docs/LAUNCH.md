# Launch checklist

Everything needed to put t3;dw online with `noindex`, show Theo, and later open it up (PLAN.md decision 4). Nothing here has been done yet unless it's ticked.

## Ready in the repo

- [x] About page (`/about/`), linked from the footer on every page. Its contact is the repo's GitHub issues.
- [x] **Keep the repo private until Theo says yes.** It holds every digest, so making it public is publishing. Add Theo as a collaborator instead, so he can read the code and data and use the About page's issues link while it stays private to everyone else.
- [x] **Put the site behind a login** (Cloudflare Access, his email allowed), not just `noindex`.
- [x] `noindex, nofollow` on every page by default. Build with `NOINDEX=0` to lift it.
- [x] `robots.txt` lets crawlers in (so they see the noindex tag); `NOINDEX=0` also builds `sitemap-index.xml` and points `robots.txt` at it.
- [x] `wrangler.jsonc`: Workers static assets from `site/dist`, custom domain `t3dw.joshka.net`.

## Deploy (Josh, in Cloudflare)

1. Workers & Pages → Create → Import a repository → `joshka/t3dw`.
2. Build command `pnpm install && pnpm build`, deploy command `npx wrangler deploy`. No environment variables: leaving `NOINDEX` unset keeps `noindex` on.
3. The `routes` entry in `wrangler.jsonc` attaches `t3dw.joshka.net` on the first deploy (the joshka.net zone must be on the same Cloudflare account).
4. Check the live site: `curl -s https://t3dw.joshka.net/ | grep robots` shows the noindex tag, `/about/` loads, search works.
5. Every push from `pnpm sync` then redeploys. PR branches build as Workers previews (`previews` in `wrangler.jsonc`, deploy command `npx wrangler preview` for non-production branches).

## Message to Theo (sent on X, 2026-11-20, 9:45 PM)

> hey Theo - I don't have the time / attention for two or 3 hours of theo each week, so I built [t3dw.joshka.net](https://t3dw.joshka.net) to scratch my own itch. it digests each video: what you said, what's worth watching, timestamps, how your takes change over time, your sponsors (with your links).
>
> it's behind a login for now, what email should I add?
> I've invited you to the github repo if you'd prefer to take a look that way.
>
> curious if you:
> a) care about it
> b) would push back against it being public
> c) would want to do this yourself
>
> no pressure either way, happy to keep it private.

Follow-up (9:47 PM): "To be clear - this is pure ACK/NAK - I understand the reasons for both and why you might choose them."

Sent with a screenshot of the latest video's digest on the feed. Waiting on his reply.

## Only if Theo says yes

Going public needs his explicit yes; no answer means it stays private. If he says no, leave it behind the login as a private tool, or take it down if he asks.

1. Remove the Cloudflare Access app (the login), set `NOINDEX=0` in the Workers Builds environment, and redeploy. Check `curl -s https://t3dw.joshka.net/robots.txt` shows the `Sitemap:` line and the sitemap lists the video pages.
2. If not done already, make the GitHub repo public. Set `REPO_PUBLIC=1` in the Workers Builds environment (turns on the "Something not quite right?" issue link on video pages), and link the repo from the footer and the About page.
3. Then the Phase 4 open-source items in PLAN.md.
