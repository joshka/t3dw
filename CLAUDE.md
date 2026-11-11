# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"t3 rants": an unofficial, affectionate digest site for Theo's (t3.gg) YouTube videos. Transcripts are indexed once (segmented, labelled, embedded), and a static Astro site renders digests, per-video segment outlines, topic story arcs, related-moment crosslinks and Pagefind search. Planned deploy: Cloudflare static assets on a joshka.net subdomain (or subfolder).

Read `DIGEST-RULES.md` before writing or changing any digest text, prompts or styling. It records the owner's decisions on structure, writing style (story not labels, no AI-sounding prose), visual hierarchy, keyboard behaviour and storage, and it should be updated when new feedback arrives.

## Tooling

- One ecosystem: Node 26 + pnpm, pinned in `mise.toml`. Run commands through `mise exec --` (or an activated mise shell). Pipeline scripts are TypeScript run directly by Node (no build step). The owner prefers Rust > Node > Go > Python; don't add Python or another package manager. Machine-specific setup (schedulers, keychain entries) stays out of the repo.
- pnpm workspace: root `package.json` holds the pipeline; `site/` is the Astro package.
- External CLI: `yt-dlp` (Homebrew) for listing uploads and downloading auto-captions.
- Secrets: `OPENAI_API_KEY` from the environment, falling back to a macOS Keychain entry `t3rants-openai`. Anthropic calls use the SDK's normal credential chain (`ant auth` profile or `ANTHROPIC_API_KEY`). Never write keys into the project.

## Commands

```sh
pnpm pull [--limit N] [--refresh]   # yt-dlp: new uploads -> cache/subs, metadata + sponsor/sources -> data/videos/<id>.json
pnpm segment [--force] [<id>...]   # transcripts -> data/segments/<id>.json (model via --model; Opus 5.5 is the agreed default)
pnpm digest [--force] [<id>...]    # segments + transcript -> data/digests/<id>.json, newest first (Opus 5.5)
pnpm arcs [--force] [--dry] [<slug>...]  # topic segments, oldest first -> data/arcs/<slug>.json "where things stand" (Opus 5.5)
pnpm embed                         # segments -> embeddings in cache/index.db -> data/related.json (OpenAI)
pnpm check [<id>...]               # free checks: schemas, segment coverage, digest shape, style rules, numbers/quotes vs captions
pnpm build                         # Astro static build + Pagefind index into site/dist
pnpm dev                           # Astro dev server (search only works after a build)
pnpm --filter site exec astro preview --port 4321   # serve the built site; `astro preview stop` to stop
pnpm typecheck                     # tsc over pipeline/
```

`pnpm check` is the test suite for data; run it after any change to `data/` or the pipeline. Verify layout changes in a real browser (light and dark, with points expanded) before reporting them done.

## Architecture

Data flows one way: `cache/` (rebuildable, git-ignored) -> `data/` (committed JSON) -> `site/` (reads `../data` at build time via `site/src/lib/data.ts`).

- `cache/subs/<id>.en.json3` + `<id>.info.json`: yt-dlp auto-captions and metadata. `cache/index.db`: `node:sqlite` vector cache keyed by `<videoId>@<startSeconds>` with a content hash, so `pnpm embed` only re-embeds changed segments.
- `pipeline/common.ts`: paths, `videoInfo`, `transcriptLines` (captions grouped into ~20s `[seconds] text` lines, the format every prompt uses), and `writeJson`, which writes via temp file + rename. Keep that pattern: an earlier script truncated a file by opening it for writing before reading it.
- `data/topics.yaml`: the topic registry. The segmenter may only use these slugs (or propose `new:<slug>` for human review), which keeps story-arc pages consistent.
- `data/segments/<id>.json`: `{ video, model, segments[] }`; segments cover the video end to end (each `end` equals the next `start`), with `kind` (sponsor/intro/outro are excluded from arcs and related links), `topics`, `things`, `claims`.
- `data/digests/<id>.json`: the digest (tldr, watch, summary, points with `lead`/`text`/`t`/markdown `detail`). The first 10 were written by Claude in conversation with Josh's feedback (`reviewed: true`, the style examples); the rest come from `pnpm digest` (Opus 5.5, transcript + segments, prompt built from DIGEST-RULES.md). `PLAN.md` holds the agreed plan and build order.
- `data/videos/<id>.json`: metadata from `pnpm pull`, plus `sponsorLinks [{name,url}]` (every sponsor's soydev.link URL), `sources[]`, `blurb` and `editor` parsed from Theo's description template. Theo's take on each sponsor (`sponsors[]`: paid / invested / reacted-video, firsthand, take) comes from the segmenter. The site shows the sponsor line and credits from it.
- `data/arcs/<slug>.json`: the "where things stand" paragraph on `/topics/<slug>/`, built from that topic's segment summaries and claims, oldest first. It records `through` (the latest video) and a hash per included video: a newer video is appended to the paragraph, an older, removed or re-segmented one rebuilds the topic. Moment links are written `[Sep 22](videoId@start)` and become `/v/<id>/#t-<start>` at build time; `pnpm check` validates them and flags stale arcs. Topics from a single video get no arc, since it would repeat that video's digest.
- `data/related.json`: segment key -> top related segments in other videos (cosine >= 0.5).
- Site: `layouts/Base.astro` owns the chrome and the keyboard script (j/k across `[data-nav]` blocks, o/Enter toggles that block's `<details>`, O all, / search, `#t-<seconds>` deep links open a segment). `components/Digest.astro` and `components/Segment.astro` are reused across the feed, `/v/<id>/` and `/topics/<slug>/`. All internal links go through `href()` so `BASE_PATH` works; `SITE_URL`/`BASE_PATH` env vars pick subdomain vs subfolder.
