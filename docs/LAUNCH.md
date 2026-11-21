# Launch checklist

Everything needed to put t3;dw online with `noindex`, show Theo, and later open it up (PLAN.md decision 4). Nothing here has been done yet unless it's ticked.

## Ready in the repo

- [x] About page (`/about/`), linked from the footer on every page. Its contact is the repo's GitHub issues.
- [ ] **Make the repo public before messaging Theo.** The About page sends corrections and removal requests to `github.com/joshka/t3dw/issues`, which is a 404 for everyone else while the repo is private.
- [x] `noindex, nofollow` on every page by default. Build with `NOINDEX=0` to lift it.
- [x] `wrangler.jsonc`: Workers static assets from `site/dist`, custom domain `t3dw.joshka.net`.

## Deploy (Josh, in Cloudflare)

1. Workers & Pages → Create → Import a repository → `joshka/t3dw`.
2. Build command `pnpm install && pnpm build`, deploy command `npx wrangler deploy`. No environment variables: leaving `NOINDEX` unset keeps `noindex` on.
3. The `routes` entry in `wrangler.jsonc` attaches `t3dw.joshka.net` on the first deploy (the joshka.net zone must be on the same Cloudflare account).
4. Check the live site: `curl -s https://t3dw.joshka.net/ | grep robots` shows the noindex tag, `/about/` loads, search works.
5. Every push from `pnpm sync` then redeploys, and pull requests get preview URLs.

## Message to Theo (draft, not sent)

> Hey Theo, I built an unofficial digest site for your videos: https://t3dw.joshka.net
>
> Each video gets a one-line summary, what's worth watching, and a few points that link to the exact second on YouTube. Topic pages follow how your take on things (models, harnesses, T3 Code) changed over time. It's generated with Opus 5.5 from the auto-captions and checked against them, and it updates twice a day.
>
> A few things I tried to get right:
> - Every sponsor gets a line with your own soydev.link URL, so clicks still count, plus what you actually said about the product.
> - No transcripts, clips or thumbnails. Everything links back to the video.
> - It's `noindex` and I haven't posted it anywhere. I wanted you to see it first.
>
> If you want anything changed or taken down, say so and it's done. The name is "t3;dw" (too long; didn't watch); happy to rename it if you'd rather it didn't lean on t3.
>
> Josh

## After Theo has seen it (or two weeks with no objection)

1. Set `NOINDEX=0` in the Workers Builds environment and redeploy.
2. If not done already, make the GitHub repo public. Set `REPO_PUBLIC=1` in the Workers Builds environment (turns on the "Something not quite right?" issue link on video pages), and link the repo from the footer and the About page.
3. Then the Phase 4 open-source items in PLAN.md.
