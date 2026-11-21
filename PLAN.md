# Plan and roadmap

This file is current as of 2026-11-20. It records the settled decisions, what's built, and what comes next. For how the pipeline works, see `docs/HOW-IT-WORKS.md`.

## Where things stand

- **Data:** 223 videos (2026-01-02 to now) with segments and digests, 33 topic arcs, related moments and catchphrases.
- **Scheduled run:** `pnpm sync` runs twice a day as a T3 Code scheduled task on Josh's VM. It commits each passing video, holds failures in `cache/held/`, and pushes to GitHub.
  - The repo (`joshka/t3dw`) is private.
  - Nothing deploys from it yet. The site is served locally with `astro preview` on the VM.
- **Checks:** `pnpm check` has 0 errors. Most of the remaining warnings come from the number matcher missing numbers written out in words (see the roadmap).
- **Supercuts:** an unmerged `supercuts` branch plays each catchphrase's clips back to back. It's work in progress in another thread.

## Settled decisions

1. **Model:** Opus 5.5 for every model step: segment, digest, arcs, and verify if it's built. It was tested against Haiku and Sonnet on 2026-11-10. No Fable.
2. **Publishing:** automatic when every check passes. Anything that fails is held, and the run exits 1 so the scheduler notifies.
3. **Scheduling:** lives on the machine that runs it, never in the repo.
4. **Theo:** deploy with `noindex`, send him the link, and lift `noindex` once he's seen it or two weeks pass with no objection. Don't post it anywhere before that. Ask him about the name in the same message.
5. **Sponsors:** every video links each sponsor with Theo's own `soydev.link` URL and gives his take (DIGEST-RULES.md).
6. **Licence:** MIT for code (`LICENSE`), CC BY 4.0 for the generated data (`data/LICENSE`). The videos and words are Theo's, and no transcripts are published.
7. **Domain:** `t3dw.joshka.net`, the default in `astro.config.mjs`.
8. **Feed:** one page grouped by month, with the timeline rail. At 223 videos it still feels light (Josh, 2026-11-20), so the per-month archive pages are dropped unless it gets slow.
9. **Verify step:** deferred (Josh, 2026-11-11). `pnpm check` is the only gate.

## Done

- **Pipeline:** pull, segment, digest, check, arcs, retag, embed, phrases, and sync with its hold, release, retry and report flow.
- **Backfill:** 2026 back to January 2. It ran without the Batch API.
- **Site:**
  - feed with month rail
  - video pages with sponsor line and credits
  - topic pages with arcs
  - joke and mantra lists
  - catchphrases page
  - Pagefind search
  - keyboard navigation
- **First reviewed digests:** 10, the style examples.
- **Repo:** README, how-it-works primer, licences.

## Roadmap

Ordered by what unblocks the most. Each item is small unless marked.

### 1. Make it shareable (next)

The About page, the `noindex` flag and `wrangler.jsonc` are built (2026-11-20). What remains is in `docs/LAUNCH.md`: the Cloudflare setup and the message to Theo.

1. **About page:**
   - unofficial, and made by Josh
   - how it's generated, with the models named
   - what's checked
   - that no transcripts are published
   - how to report an error
   - a contact for Theo or a sponsor to ask for changes or removal
   Link it from the footer, along with the repo once it's public.
2. **`noindex` meta tag** behind an env var, on by default until decision 4 resolves.
3. **Deploy:** `wrangler.jsonc` serving `site/dist` as Cloudflare static assets, with Workers Builds on push (build command `pnpm build`). The build needs no secrets, because it reads only `data/`.
4. **Message to Theo:** the link, what it is, the sponsor line, the offer to change or remove anything, and the name question.

### 2. Fewer false holds

1. **Number matcher:** teach `check.ts` the spellings captions actually use:
   - "three hundred fifty thousand" for $350k
   - "37" for $3,700 (prices said in hundreds)
   - "80 and $100,000" as a range
   - "15" for 15,000 when the unit was said earlier
   Each false hold costs a manual release.
2. **One-liner length:** decide whether 110 characters is the right cap. 13 digests exceed it, and none read badly.
3. **CI:** a GitHub Action runs `pnpm typecheck`, `pnpm check` and `pnpm build` on pull requests. It needs no secrets, so it works for forks.

### 3. Browsing

1. **Digest point to outline:** each point also links to its segment on `/v/<id>/#t-…`, so you can read around it without leaving the site.
2. **Topic chips** on feed digests, leading into the topic pages.
3. **Previous and next video** links (and keys) on `/v/<id>/`.
4. **Atom feed** (`@astrojs/rss`): one entry per video with the one-liner and summary.
5. **Predictions page:** segments already tag claims as `prediction`. List them by date with links.
6. **Supercuts:** finish and merge the `supercuts` branch. Clips must play through the YouTube player, never as rehosted video files.

### 4. Open source

1. **Make the repo public** (after Theo has seen the site).
2. **CONTRIBUTING.md** with the three contributions that need no API key:
   - fix a digest (and say which timestamp backs the change)
   - add a glossary name
   - propose a topic
3. **"Fix this" link** on every video page, pointing at that digest's JSON on GitHub. Plus an issue form for "this is wrong" with fields for the video, the timestamp and what he said.
4. **A merged correction sets `reviewed: true`**, which protects it from regeneration.
5. **Prompts as files** in `pipeline/prompts/*.md`, so a prompt change reads as a normal diff. The rules part already comes from DIGEST-RULES.md.

### Later, or only if needed

- **Verify step:** a second model checks each digest statement against the transcript. It's worth building if a wrong figure ever gets past `check`. It should cover arcs too (about $1.50 for all arcs, estimated).
- **Pre-2026 backfill:** about $0.50 per video, estimated. Use the Batch API for half price.
- **Batch API for `--force` reruns** after a prompt or model change. Before any such change, rerun 3 reviewed digests into `cache/compare/` and compare.

### Cut

- Ollama embedding fallback.
- Publishing transcripts in any form.
- Thumbnails and embedded players.
- Comments and accounts.
- Other channels (`CHANNEL` stays the one constant).
- `/things/<name>` pages (search covers them).
- Tracking whether predictions came true.
- Per-month archive pages (decision 8).

## Keeping it accurate and in Josh's style

1. **DIGEST-RULES.md is the single source.** Prompts read it at run time, and `check.ts` enforces the parts a regex can. A rule given in conversation goes into it the same day.
2. **Editing a digest is feedback.** Set `reviewed: true` on it, and the reviewed digests become the prompt's examples.
3. **Each digest records `model` and `generated`,** so a later model upgrade can find what to redo.
