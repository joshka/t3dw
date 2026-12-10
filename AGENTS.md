# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex and others) working in this repository. `CLAUDE.md` imports it.

## What this is

"t3;dw" (too long; didn't watch): an unofficial digest site for Theo's (t3.gg) YouTube videos. Transcripts are indexed once (segmented, labelled, embedded), and a static Astro site renders digests, per-video segment outlines, topic story arcs, related-moment crosslinks and Pagefind search. Deployed as Cloudflare Workers static assets at `t3dw.joshka.net` (a subfolder deploy also works, via `BASE_PATH`).

`docs/HOW-IT-WORKS.md` is the primer on how the pipeline fits together; `PLAN.md` has decisions, status and the roadmap.

`CONTRIBUTING.md` covers the no-API-key contributions (digest fixes set `reviewed: true` so they aren't regenerated, glossary names, topics).

Read `DIGEST-RULES.md` before writing or changing any digest text, prompts or styling. It records the owner's decisions on structure, writing style (story not labels, no AI-sounding prose), visual hierarchy, keyboard behaviour and storage, and it should be updated when new feedback arrives.

## Tooling

- One ecosystem: Node 26 + pnpm, pinned in `mise.toml`. Run commands through `mise exec --` (or an activated mise shell). Pipeline scripts are TypeScript run directly by Node (no build step). The owner prefers Rust > Node > Go > Python; don't add Python or another package manager. Machine-specific setup (schedulers, keychain entries) stays out of the repo.
- pnpm workspace: root `package.json` holds the pipeline; `site/` is the Astro package.
- External CLI: `yt-dlp` on the PATH (any install method) for listing uploads and downloading auto-captions.
- Changes: one PR per change from a jj workspace under `work/<name>` (see the backfill lessons below; `work/` is ignored via `.git/info/exclude`, not `.gitignore`), opened with `gh` since T3's PR tool can't see jj workspaces. Each PR branch deploys to `https://<branch>.t3dw.joshka.net`, so a PR description can link straight to the pages it changes (`https://<branch>.t3dw.joshka.net/search/?q=bun`). The preview exists only once the Workers Builds check has passed, so wait for it before saying a link is live. The merge method and local cleanup are Josh's, in `CLAUDE.local.md` / `AGENTS.override.md` on his machine. Wherever you merge, check the PR shows `merged: true` before deleting its branch: deleting an open PR's branch closes it.
- Secrets come from the environment: `OPENAI_API_KEY` for embeddings; Anthropic calls use the SDK's normal credential chain (`ANTHROPIC_API_KEY` or an `ant auth` profile). Never write keys into the project.

## Commands

```sh
pnpm pull [--limit N] [--refresh]   # yt-dlp: latest 30 uploads; new ones -> cache/subs, metadata (re-fetched for a week) -> data/videos/<id>.json
pnpm segment [--force] [--batch] [<id>...]   # --batch: Message Batches API, half price; transcripts -> data/segments/<id>.json (model via --model; Opus 5.5 is the agreed default)
pnpm digest [--force] [--batch] [<id>...]    # --batch as for segment; segments + transcript -> data/digests/<id>.json, newest first (Opus 5.5)
pnpm arcs [--force] [--dry] [<slug>...]  # topic segments, oldest first -> data/arcs/<slug>.json "where things stand" (Opus 5.5)
pnpm retag <slug>... [--dry] [-- <id>...]   # tag existing segments with topics added later (reads segment summaries, not transcripts)
pnpm phrases                       # catchphrases (data/phrases.yaml) found in captions -> data/phrases.json, no model
pnpm embed                         # segments -> embeddings in cache/index.db -> data/related.json (OpenAI)
pnpm check [<id>...]               # free checks: schemas, segment coverage, digest shape, style rules, numbers/quotes vs captions, arc links/figures/staleness
pnpm sync [--no-push] [--dry]      # the scheduled run: pull, segment, digest, check, commit each passing video, arcs, embed, build, push
pnpm sync --limit 530 --since 2025-01-01 --skip-arcs --batch   # a backfill: segments and digests go through the Batch API (half price, results within 24h)
pnpm sync --report                 # held videos and arcs, proposed topics, names the glossary lacks (--days N, default 7)
pnpm sync --release <id> | --retry <id>   # publish a held video as it stands in cache/held/<id>/, or regenerate it
pnpm build                         # Astro static build + Pagefind index into site/dist
pnpm dev                           # Astro dev server (search only works after a build)
pnpm --filter site exec astro preview --port 4321   # serve the built site; `astro preview stop` to stop
# from another machine: add --host 0.0.0.0, and set ALLOWED_HOSTS=<hostname>[,...] so Astro answers to that name
pnpm typecheck                     # tsc over pipeline/
```

Gotchas:
- The fetch script is `pnpm pull` and the update script is `pnpm sync` because `pnpm fetch` and `pnpm update` are built-in pnpm commands (`pnpm update` upgrades dependencies).
- Some video IDs start with `-` (e.g. `-XWSJM-Ue-o`); pass IDs after `--` (`pnpm segment -- <ids>`) or Node parses them as options.
- Stop servers with `astro preview stop` or by PID. Don't `pkill -f` a pattern that also appears in your own command line; it kills the command itself.

Lessons from the 2025 backfill (290 videos, about $63):
- `--batch` costs half (about $0.12 a video against $0.25 live for segment plus digest) and 290 requests came back in minutes, but results can take up to 24h while sync holds its lock. Use it for backfills and `--force` reruns; keep the scheduled run live, where it would save about a dollar a week.
- `pnpm retag --dry` calls the model just like the real run, so it costs the same. Dry-run only when the tags need reviewing first.
- Backfill through `pnpm sync --limit N --since <date>`, not a separate `pnpm pull`: pull writes `data/videos/`, and sync then refuses to start with uncommitted changes in `data/`.
- `pnpm sync --retry <id>` deletes the held files, metadata included. For a video outside the latest 30 uploads, pass the same `--limit`/`--since` in that run or it isn't pulled back.
- Proposed topics: add one only if it covers 3+ videos once related proposals are merged (a one-video topic gets no arc). Map the rest onto existing topics or drop them.
- `pnpm check` pairs straight double quotes across a point's fields, so a quoted term in a lead plus a quote in its detail reads as a quote missing from the captions. Most held figures were read off the screen or garbled by the captions ("$4.5,000", "35 and 1/2"): reword to what he says, don't just delete.
- Work in a jj workspace under `work/` when other agents share the repo (`jj workspace add --colocate`, so sync's git commands work). jj leaves git `HEAD` detached in the main checkout, which is fine: sync compares with `origin/main` and publishes from a detached `HEAD`. It refuses to publish commits it didn't make, so don't leave your own there.

`pnpm check` is the test suite for data; run it after any change to `data/` or the pipeline. Verify layout changes in a real browser (light and dark, with points expanded) before reporting them done.

## Architecture

Data flows one way: `cache/` (rebuildable, git-ignored) -> `data/` (committed JSON) -> `site/` (reads `../data` at build time via `site/src/lib/data.ts`).

- `cache/subs/<id>.en.json3` + `<id>.info.json`: yt-dlp auto-captions and metadata. `cache/index.db`: `node:sqlite` vector cache keyed by `<videoId>@<startSeconds>` with a content hash, so `pnpm embed` only re-embeds changed segments.
- Prompts live in `pipeline/prompts/*.md` with `{key}` placeholders, filled by `prompt(name, vars)` in `common.ts`. The rules parts come from DIGEST-RULES.md at run time.
- `pipeline/common.ts`: paths, `videoInfo`, `transcriptLines` (captions grouped into ~20s `[seconds] text` lines, the format every prompt uses), and `writeJson`, which writes via temp file + rename. Keep that pattern: an earlier script truncated a file by opening it for writing before reading it.
- `data/topics.yaml`: the topic registry. The segmenter may only use these slugs (or propose `new:<slug>` for human review), which keeps story-arc pages consistent. A topic with `from: [slugs]` is derived (`model-picks`): it gathers those topics' segments for its arc and page, and the segmenter is never offered it. `group:` puts a topic in a section of the topics index (company first: Anthropic holds anthropic-models and claude-code, OpenAI holds openai-models and codex) (`inTopic` in `common.ts`, `topicTimeline` in the site). `style: joke` or `style: mantra` turns a topic's arc into a dated list (running jokes like `model-picks`, mantras like `be-nice`; DIGEST-RULES.md, Running jokes and mantras), shown in their own section of the topics index.
- `data/segments/<id>.json`: `{ video, model, segments[] }`; segments cover the video end to end (each `end` equals the next `start`), with `kind` (sponsor/intro/outro are excluded from arcs and related links), `topics`, `things`, `claims`.
- `data/digests/<id>.json`: the digest (tldr, watch, summary, points with `lead`/`text`/`t`/markdown `detail`). The first 10 were written by Claude in conversation with Josh's feedback (`reviewed: true`, the style examples); the rest come from `pnpm digest` (Opus 5.5, transcript + segments, prompt built from DIGEST-RULES.md). `PLAN.md` holds the decisions, status and roadmap.
- `data/videos/<id>.json`: metadata from `pnpm pull`, plus `sponsorLinks [{name,url}]` (every sponsor's soydev.link URL), `sources[]`, `blurb` and `editor` parsed from Theo's description template. Theo's take on each sponsor (`sponsors[]`: paid / invested / reacted-video, firsthand, take) comes from the segmenter. The site shows the sponsor line and credits from it, and `/sponsors/` indexes every paid read and investment disclosure. The segmenter sometimes mislabels: a plan he pays for or his own product as `invested`, or a caption-garbled sponsor name ("Roark" for Rork); fix those in the segment file.
- `data/arcs/<slug>.json`: the "where things stand" paragraph on `/topics/<slug>/`, built from that topic's segment summaries and claims, oldest first (prompt from DIGEST-RULES.md, "Topic arcs" plus the Writing rules). It records `through` (the latest video) and a hash per included video: a newer (or same-day) video is appended to the paragraph, an older, removed or re-segmented one rebuilds the topic. Moment links are written `[Sep 22](videoId@start)` and become `/v/<id>/#t-<start>` at build time; `pnpm check` validates them and flags stale arcs. Topics from a single video get no arc, since it would repeat that video's digest.
- `data/links.yaml`: checked URLs for products, projects and people in segments' `things` (by name or alias), grouped by kind, labs first (the groups are the sections of `/mentions/`; a `match:` regex collapses a model family, so "Opus 4.6" and "Opus 5.5" are both Opus), plus a `_skip` list of names deliberately left unlinked. Video pages show a "Mentioned" line, and `/mentions/` indexes every linked name with the videos it comes up in. `pnpm check` validates it; `pnpm sync --report` lists names in 3+ videos that have neither a link nor a skip entry. Never add a URL you haven't opened.
- `data/related.json`: segment key -> top related segments in other videos (cosine >= 0.5).
- `data/phrases.yaml` -> `data/phrases.json`: catchphrases ("peace nerds", "I was wrong" versus "I was right", ...) and where each is said, as video id and second only, never caption text. `/phrases/` links each to YouTube a couple of seconds early. Check a pattern's hits before adding one: "I told you" is mostly "what if I told you".
- `pnpm sync` (`pipeline/sync.ts`) runs the other scripts as child processes and is the only one that commits. A video with any `pnpm check` error or warning (except a missing sponsor link or a point count outside 5-10, or a figure that is in the captions but not near its point), including a `new:` topic, is held: its files move from `data/` to `cache/held/<id>/` with the reasons in `cache/held/<id>.md`, so `data/` always matches what is published, and later runs skip it. An arc that fails its check is reverted and held in `cache/held/arcs/<slug>.md` until that file is deleted. `pnpm pull` fails the run when yt-dlp fails and gets nothing (so a broken yt-dlp is not mistaken for a quiet week), and a listed video still without captions 24h after first being seen (`cache/pending-captions.json`) is held at the pull step. The run starts by putting the checkout on top of `origin/main` (rebasing its own unpublished commits if a PR merged meanwhile), does so again before pushing, and only commits, without publishing, on a branch other than `main`. It refuses to start with uncommitted changes in `data/`, unless the last run was killed (its `cache/sync.lock` is still there): then it carries on from what that run left. It takes `cache/sync.lock`, and exits 1 when it holds something new or a step fails, which is the scheduler's cue to notify. Model calls retry dropped streams, overloads and 5xx errors (`withRetry` in `common.ts`); a topic whose arc still fails is skipped and reported without stopping the other topics; commits a failed push left behind go out on the next run. There is no verify step yet, so `pnpm check` is the only gate.
- Site: `layouts/Base.astro` owns the chrome and the keyboard script (j/k across `[data-nav]` blocks, o/Enter toggles that block's `<details>`, O all, / search, `#t-<seconds>` deep links open a segment). Selection follows scrolling; the feed's timeline rail (`pages/index.astro`) highlights the selected video. DIGEST-RULES.md has the details. The feed loads its newest months in `/` and each older year from a hashed, immutable `/feed/<hash>/<year>/` page right after first paint, so Cmd+F still covers every video (docs/HOW-IT-WORKS.md, "How the home feed stays fast", has the why and the parts that depend on it). `components/Digest.astro` and `components/Segment.astro` are reused across the feed, `/v/<id>/` and `/topics/<slug>/`. All internal links go through `href()` so `BASE_PATH` works; `SITE_URL`/`BASE_PATH` env vars pick subdomain vs subfolder.
- Build-time images: `site/src/lib/og.ts` renders OG cards (`pages/og/site.png`, `og/v/<id>.png`, `og/topics/<slug>.png`, 1200x630) and the "t3;" over "dw" mark (`favicon.svg`, `favicon.ico`, `apple-touch-icon.png`) with satori + resvg + Inter, so text is paths and needs no installed fonts. `Base.astro` takes `image` (a card path) and `published` (makes the page an `og:type=article` with a date), and writes canonical, `og:*`, `twitter:card` and `theme-color`. `src/integrations/check-cards.ts` fails the build if any page's `og:image` file is missing or not a PNG, so a new page type needs a card route (or uses the site card).
- Env switches (all default to the public site): `NOINDEX=1` adds `noindex` to every page and drops the sitemap (`@astrojs/sitemap`; `pages/robots.txt.ts` always allows crawling and lists the sitemap when indexed). `REPO_PUBLIC=0` hides the "Something not quite right?" issue links.
- Search: `pages/search-records.json.ts` emits one record per content segment (a moment), digest and topic arc, and `integrations/search-index.ts` indexes them with Pagefind's Node API after the build (no HTML scraping, so page chrome never shows in excerpts). `pages/search.astro` queries with Pagefind's JS API and renders moments grouped by video in the page, with `?q=` in the URL; results are `[data-nav]` blocks, and o/Enter on a block without `<details>` follows its `a[data-open]`.
- Deploy: `wrangler.jsonc` serves `site/dist` via Workers Builds on each push to `main`; PR branches deploy as public Workers previews (`npx wrangler preview`) at `https://<branch>.t3dw.joshka.net` (`previews_enabled` on the route; Cloudflare reads it from the production deploy). Keep `not_found_handling: "404-page"` (without it `404.html` is never served) and `previews: {}` (without it preview builds fail). Cache headers live in `site/public/_headers` (hashed `/_astro/*` and `/feed/<hash>/*` immutable; `/og/*` and favicons a day, since they keep their URLs when text changes).
