# Plan and roadmap

This file is current as of 2026-11-20. It records the settled decisions, what's built, and what comes next. For how the pipeline works, see `docs/HOW-IT-WORKS.md`.

## Where things stand

- **Data:** 223 videos (2026-01-02 to now) with segments and digests, 43 topic arcs over 40 topics, related moments, catchphrases, and 172 checked links.
- **Scheduled run:** `pnpm sync` runs twice a day as a T3 Code scheduled task on Josh's VM. It commits each passing video, holds failures in `cache/held/`, and pushes to GitHub.
  - The repo (`joshka/t3dw`) is private.
  - Nothing deploys from it yet. The site is served locally with `astro preview` on the VM.
- **Checks:** `pnpm check` has 0 errors, and no published video would be held. The remaining warnings are point counts over 10 and figures said away from their point, which don't hold.
- **Supercuts:** an unmerged `supercuts` branch plays each catchphrase's clips back to back. It's work in progress in another thread.

## Settled decisions

1. **Model:** Opus 5.5 for every model step: segment, digest, arcs, and verify if it's built. It was tested against Haiku and Sonnet on 2026-11-10. No Fable.
2. **Publishing:** automatic when every check passes. Anything that fails is held, and the run exits 1 so the scheduler notifies.
3. **Scheduling:** lives on the machine that runs it, never in the repo.
4. **Theo:** it stays private until he says yes. Deploy behind a login (Cloudflare Access) with `noindex`, send him the link and ask (Josh, 2026-11-21: this is a permission thing; silence is not a yes). The repo stays private too, since it holds the digests. If he says no, it stays a private tool. Ask about the name only if he's fine with it going public.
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
  - catchphrases page, with per-video counts for his most-used words and a swear jar
  - predictions page, mentions index (model families grouped under their company), sponsors and disclosures page
  - topics grouped by company and theme, and a sort control (A–Z, most videos, latest) on the indexes
  - About page, Atom feed, noindex by default, usable from 320px to 1920px
  - Pagefind search
  - keyboard navigation
- **First reviewed digests:** 10, the style examples.
- **Repo:** README, how-it-works primer, licences, CI, prompts in `pipeline/prompts/*.md`.
- **Topics split (2026-11-20):** Claude Code, Codex, MCP and Model comparisons out of harnesses and the lab topics; per-lab model topics for Google, Meta, xAI, Kimi, DeepSeek and GLM. `normalizeTopics` in `common.ts` keeps it that way for new videos (narrowest topic wins; a cross-lab comparison drops its lab topics).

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

Done (2026-11-20). Spoken numbers, ranges, prices in hundreds, rounded millions and "last year" dates now match, a figure said elsewhere in the video no longer holds, and the one-liner warning starts above 126 characters (the longest published). No published video would be held now. CI (`.github/workflows/ci.yml`) runs typecheck, check and build on pull requests and pushes.

### 3. Browsing

Done (2026-11-20):
- previous and next links on video pages
- the Atom feed (`/feed.xml`) and the predictions page (`/predictions/`)
- an "outline" link on each digest point, to its segment on the video page
- topic chips on feed digests
- links: `data/links.yaml` (143 checked URLs), a "Mentioned" line on video pages, and the `/mentions/` index

1. **Links upkeep:** fill in the names `sync --report` lists (T3 Code, Julius, Lakebed, Pi, Council, …), whose URLs need someone who knows them.
2. **Supercuts:** finish and merge the `supercuts` branch. Clips must play through the YouTube player, never as rehosted video files.

### 4. Open source

1. **Make the repo public** (after Theo has seen the site).
2. **CONTRIBUTING.md** with the three contributions that need no API key:
   - fix a digest (and say which timestamp backs the change)
   - add a glossary name
   - propose a topic
3. **"Something not quite right?" link** on every video page, opening a GitHub issue prefilled with the video, its digest file and blanks for the timestamp and what he said. Built; it shows when the site is built with `REPO_PUBLIC=1`.
4. **A merged correction sets `reviewed: true`**, which protects it from regeneration.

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
