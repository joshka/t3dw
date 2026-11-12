# Plan: next phase of t3;dw

Written 2026-11-10 from CLAUDE.md, DIGEST-RULES.md, the pipeline and site code, and the 10 indexed videos.
Costs marked "est." are estimates. Only the segmenting cost (2¢ / 9¢ / 20¢ per video) was measured.

## Decisions (settled 2026-11-10)

Josh accepted the recommendations except where noted.

1. **Model per step.** Opus 5.5 for every model step: segmenting, digests, arc summaries, verify. No Fable trial (Josh: not worth Fable time without a strong benefit).
2. **Publishing new videos.** Publish automatically when every check passes, and hold the video back with a notification when one fails. Reviewing each video by hand would stall the site the first week you're busy.
3. **Where the daily run lives.** Deferred until Josh's Linux VM is running. The repo ships `pnpm sync` only; scheduling it (cron, systemd timer) is local machine setup and stays out of the repo. Cloudflare builds and deploys on push.
4. **Theo.** Deploy with `noindex`, send him the link, and lift `noindex` once he's seen it or two weeks pass with no objection. Don't post it anywhere before that.
5. **Sponsor line.** One line per video with his own `soydev.link` URL from the description, so clicks still count for him. All 10 descriptions have one in a parseable form.
6. **Licence.** MIT for code. CC BY 4.0 for `data/` (digests, segments, topics, glossary). The About page says the videos and words are Theo's and no transcripts are redistributed.
7. **Backfill depth.** 90 days first (about 70 videos, about $20 est. with the Batch API), then the rest of 2026 once the checks have proved themselves.
8. **Domain.** `t3dw.joshka.net`. It's already the default in `astro.config.mjs` and avoids base-path bugs.
9. **`prototype/`.** Delete it before the first commit. It's superseded, and it's the only Python in the repo.
10. **The name.** Renamed from "t3 rants" to "t3;dw" (2026-11-11; `t3dw` where a semicolon can't go). Ask Theo about it in the same message as decision 4.
11. **GitHub and deploy.** Skipped for now (Josh: local use comes first; the Cloudflare deploy is publishing and comes later). Phase 2 deploy steps wait for that.

## What each video produces

| File | Made by | Contents |
| --- | --- | --- |
| `cache/subs/<id>.*` | `pnpm pull` (yt-dlp) | Captions and info.json. Git-ignored, never published. |
| `data/videos/<id>.json` | `pnpm pull` (no model) | Title, date, duration, chapters, `sponsor {name, url}`, `sources[]` from the description. |
| `data/segments/<id>.json` | `pnpm segment` (Opus 5.5) | As today. Chapters go into the prompt as hints. |
| `data/digests/<id>.json` | `pnpm digest` (Opus 5.5) | As today, plus `model`, `reviewed`, `verified`. |
| `cache/verify/<id>.json` | `pnpm verify` (Opus 5.5) | Each number, quote and attribution with the transcript line that supports it. |
| `data/arcs/<slug>.json` | `pnpm arcs` | "Where things stand" paragraph per topic, regenerated when the topic gains segments. |
| `data/related.json` | `pnpm embed` (OpenAI) | As today. |

`data/videos/` exists but is empty, and `package.json` has a `fetch` script with no `pipeline/fetch.ts` behind it.

## Phase 0. First commit (done 2026-11-10)

1. Add `node_modules/` and `.obsidian/` to `.gitignore`. The root `node_modules/` is currently untracked and would be committed.
2. Delete `prototype/` and fix the "Layout" line in DIGEST-RULES.md that still tells you to run `python3 prototype/build.py`.
3. Commit what exists. Nothing is in git yet, so there is no undo for the first 10 digests.

## Phase 1. Finish the per-video pipeline

1. **`pipeline/fetch.ts`.** List uploads with `yt-dlp --flat-playlist`, download captions and info.json for ids missing from `data/videos/`, write `data/videos/<id>.json`. If captions aren't ready yet, skip and retry on the next run.
2. **Sponsor and sources parsing** in fetch. A regex over `description` for the "Thank you X for sponsoring … https://soydev.link/…" line and the "Source(s):" block. The glossary supplies the canonical sponsor name. No sponsor found is a check warning.
3. **`pipeline/check.ts`, no API calls.** It runs in CI and before every commit.
   - Schemas for every file in `data/` (zod, shared with the pipeline).
   - Segments cover the video with no gaps, and topics exist in `topics.yaml`. `new:` slugs are listed for you to accept or rename.
   - Digest shape from DIGEST-RULES.md. Tldr up to about 100 characters, 5 to 8 points, at most 2 quotes, every `t` inside the video.
   - Style lint for the mechanical rules. Em dashes, the banned filler words, colon setups.
   - Numbers and quotes, when `cache/subs` is present. Every figure in the digest must appear in the transcript near its timestamp, and every quote must fuzzy-match the captions. This is the cheap catch for the swapped-prices kind of error.
4. **Re-segment the 10 videos with Opus 5.5** (about $2). The current files are Haiku's, which dropped and lumped facts.
5. **`pipeline/digest.ts`.** Input is the full transcript plus the segments, since segments alone have already lost detail. The prompt reads the Reader, Structure, Points, Writing and Avoid sections straight from DIGEST-RULES.md, so editing the rules changes the prompt. Three reviewed digests go in as examples.
6. **Calibrate digests.** Generate 3 of the 10 with Opus 5.5 into `cache/compare/` and compare with the first-session versions before writing to `data/`.
7. **`pipeline/verify.ts`.** A second model reads the transcript and the finished digest and returns a verdict per statement (supported, unsupported, contradicted) with the transcript line. Anything other than supported blocks publishing. Runs in a fresh context with only the transcript and the digest, so it doesn't inherit the writer's reasoning.
8. **Never overwrite reviewed work.** `digest` and `segment` skip existing files without `--force`, and `--force` refuses a digest with `reviewed: true` unless you name the id.

Limit worth knowing. The check proves the digest matches the captions. It can't catch a caption that misheard a number. Chapter titles and the description are the only second source, and both go into the prompts.

Cost per new video, est.: segment 20¢, digest 15 to 25¢, verify 15¢. About 50 to 60¢, so $12 to $15 a month at Theo's pace. Prompt caching on the shared transcript prefix lowers that.

## Phase 2. Sponsors, attribution, and going public

1. **Sponsor line** under the meta line on every digest and video page. "Sponsored by CodeRabbit · soydev.link/coderabbit · read at 1:07". Small and muted like the meta line, with `rel="sponsored"`.
2. **Sponsor segment in the outline** stays a dimmed one-liner and gains the same link. Sponsor copy is never summarized as Theo's claims, and stays out of arcs and related links as now.
3. **Sources line** when the description lists them (the Anthropic article, PewDiePie's video). It's his attribution to others, so it should survive.
4. **Every point keeps its timestamp link**, and each video ends with "Watch on YouTube" and a link to the channel. No embedded player, no thumbnails, no transcript text beyond one or two short quotes per video.
5. **About page.** Unofficial, made by Josh, how it's generated (models named), what's checked, how to report an error, and a contact for Theo or a sponsor to ask for changes or removal.
6. **Footer on every page** with "Unofficial digest of Theo's videos", the About link and the repo link.
7. **`noindex` meta tag** behind an env var, on until decision 4 resolves.
8. **Deploy.** `wrangler.jsonc` with static assets from `site/dist`, Workers Builds connected to the GitHub repo, build command `pnpm build`. The site reads only `data/`, so the build needs no secrets.
9. **Message to Theo.** Link, what it is, the sponsor line, the offer to change or remove anything, and the name question.

One tension to keep in view. DIGEST-RULES.md says the digest replaces watching. That is the value to readers and also the cost to Theo, since a reader who doesn't watch doesn't see the sponsor read. The sponsor line and the timestamp links are the mitigation, and his reaction decides whether they're enough.

## Phase 3. Automation

1. **`pnpm sync`** (done 2026-11-11; `pnpm update` is a built-in pnpm command). One script that runs fetch, segment, digest, check, arcs, embed and build, then commits each video that passed and pushes. Verify joins it when built. A `new:` topic holds the video, so the registry stays under Josh's control; an arc that fails its check is reverted and held.
2. **Failures hold one video, never the run** (done). A failed check moves that video's files to `cache/held/<id>/`, writes the reasons to `cache/held/<id>.md`, and exits 1 so the scheduler can notify; the repo doesn't know how. `--release <id>` publishes the held files as they stand, `--retry <id>` regenerates. The pull step can't fail quietly either (2026-11-12): it lists the latest 30 uploads, re-fetches metadata for a week so title and description edits arrive, fails the run when yt-dlp gets nothing, and holds a video that has no captions a day after it was first listed.
3. **Scheduling** (deferred, local only): run `pnpm sync` twice a day on the Linux VM. Theo uploads about five times a week, so sooner buys nothing. The timer config lives on that machine, not in the repo.
4. **Deploy on push** via Workers Builds from phase 2. Pull requests get preview URLs for free, which is how you'd look at a contributor's digest fix.
5. **Backfill** through the Batch API, with the same prompts and half the price. Run 90 days, read ten of the results yourself, then decide on the rest.
6. **Weekly glance** (done). `pnpm sync --report` prints held videos, `new:` topic proposals, and names in `things` that the glossary doesn't know. Those three lists are the whole upkeep.

| Step | Runs on | Needs |
| --- | --- | --- |
| fetch | local machine (Linux VM planned) | yt-dlp, residential IP |
| segment, digest, verify, arcs | local machine | Anthropic credentials |
| embed | local machine | OpenAI key |
| check (schema, shape, style) | local machine and GitHub Actions | nothing |
| build, deploy | Cloudflare Workers Builds | nothing |

## Phase 4. Browsing

Ordered by how much each helps once there are 100+ videos.

1. **Feed by month.** `/` shows the latest 20 or so, with `/2026/11/` style archive pages. One page holding every digest stops working after the backfill.
2. **Atom feed** with `@astrojs/rss`, one entry per video with the tldr and summary. Subscribing beats checking back.
3. **Arc summaries, built oldest to newest** (done 2026-11-11: `pnpm arcs`, about $1.70 for all 19 topics, $2.14 spent including calibration reruns). Per-video steps run newest first so the backfill fills the site from the top. Arcs read a topic's moments in date order and record the latest video they include; a newer video is appended, an older one (normal during backfill) rebuilds that topic in order.
   Previously: A "Where things stand" paragraph at the top of each topic page, with the dated moments below it as now. Written by the digest model from that topic's segment summaries and claims, with the same rules and the same verify step.
4. **Digest point to outline.** Each point links to its containing segment on `/v/<id>/#t-…` as well as to YouTube, so you can read around a point without leaving.
5. **Topic chips on feed digests**, so the feed leads into arcs.
6. **Predictions page.** Segments already tag claims as `prediction`. One page lists them by date with links. Cheap, and no other Theo resource has it.
7. **Previous and next video** links and keys on `/v/<id>/`.

## Phase 5. Open source

1. **README.** What it is, a screenshot, how to run the site from committed data with no keys (`pnpm install && pnpm build`), how the pipeline works.
2. **CONTRIBUTING.md** with the three contributions that need no API key.
   - Fix a digest. Edit `data/digests/<id>.json` and say which timestamp backs the change.
   - Add a name to `data/glossary.yaml` when captions garble it.
   - Propose or re-describe a topic in `data/topics.yaml`.
3. **"Fix this" link** on every video page, pointing at that digest's JSON on GitHub.
4. **Issue form** for "this is wrong", with fields for video, timestamp and what he said.
5. **GitHub Actions** runs `pnpm typecheck`, `pnpm check` and `pnpm build` on pull requests. No secrets, so forks work.
6. **Prompts as files** in `pipeline/prompts/*.md`, moved out of string literals. A prompt improvement then reads as a normal diff.
7. **LICENSE (MIT) and `data/LICENSE` (CC BY 4.0)**, with the note from decision 6.
8. **A merged correction sets `reviewed: true`**, which protects it from regeneration.

## Keeping it accurate and in your style

1. DIGEST-RULES.md stays the single source. Prompts read it at run time, and `check.ts` enforces the parts a regex can.
2. The first 10 digests (written in conversation, shaped by Josh's feedback) are the reference set. Any prompt or model change is rerun on 3 of them into `cache/compare/` before it touches `data/`.
3. When you edit a generated digest, that edit is the feedback. Mark it reviewed, and the newest reviewed digests become the prompt's examples.
4. Each digest records `model` and `verified {model, date}`, so a later model upgrade can find what to redo.
5. A rule you give in conversation goes into DIGEST-RULES.md the same day, as it does now.

## Cut or defer

- **Cut.** `prototype/` and its Python build. The Ollama embedding fallback (OpenAI costs cents and the cache makes reruns free). Publishing transcripts in any form.
- **Defer until asked for.** Other channels (keep `CHANNEL` as the one constant). `/things/<name>` pages, since Pagefind search covers them. Tracking whether predictions came true. Fetching in CI. Thumbnails and embeds. Comments or accounts.
- **Leave alone.** The `cache/index.db` embedding cache, the keyboard model, the Astro and Pagefind setup, the visual hierarchy. They work and match the rules.

## Build order

1. Phase 0 commit (done).
2. `fetch.ts` (`pnpm pull`) with `data/videos/` and sponsor parsing, and the sponsor line on the site (done). It closes the shareability gap and needs no model.
3. `check.ts` (done: 0 errors, 1 known false positive; it caught a misplaced timestamp and two paraphrases in quotation marks). It will show how noisy the number check is before anything depends on it.
4. Opus re-segment, then `digest.ts` calibrated against the first-session digests.
5. `verify.ts`, then deploy with `noindex` and write to Theo. Verify is deferred (Josh, 2026-11-11: not needed yet); when built it should cover arcs as well as digests (about $1.50 for all arcs).
6. `pnpm sync` (done) and the 90-day backfill (done, 56 videos). Scheduling on the Linux VM next.
7. Phase 4 and 5 items in the order listed.
