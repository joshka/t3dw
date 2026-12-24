# How t3;dw works

A primer for someone picking this up. Read this first, then `AGENTS.md` for commands and gotchas, and `DIGEST-RULES.md` before touching any text a reader sees.

## The idea in one paragraph

Each of Theo's videos is read once by a model and turned into structured JSON: an outline of segments with topics and claims, and a short digest. That JSON is committed to `data/`. A static Astro site reads `data/` at build time and renders a feed, a page per video, a page per topic with a "where things stand" paragraph, a catchphrase page and search. No model runs when the site builds or when someone reads it. The model calls happen once per video, and are cached in git from then on.

## The three folders

```text
cache/   rebuildable, git-ignored    captions, yt-dlp metadata, embeddings, held videos, logs
data/    committed, the source of truth for the site   one JSON file per video per stage, plus registries
site/    Astro; reads ../data at build time            pages and components, no data of its own
```

Data only flows left to right: `cache/` feeds `data/`, and `data/` feeds `site/`. Delete `cache/` and you lose nothing published. The cost is that number and quote checks need the captions again, so `pnpm pull --limit 250` would have to re-download them.

## One video, start to finish

This is what `pnpm sync` does for a new upload. Every step is also a script you can run on its own.

```text
 YouTube ──yt-dlp──▶ pull ──▶ segment ──▶ digest ──▶ check ──┬─▶ commit "Add <date> <title>"
                    (free)    (Opus)      (Opus)     (free)  └─▶ hold in cache/held/<id>/
                                                                 (reasons in <id>.md)
 after all new videos:  arcs (Opus) ──▶ check arcs ──▶ embed (OpenAI) ──▶ phrases (free)
                        ──▶ commit "Update arcs, related moments and phrases" ──▶ build ──▶ push
```

### 1. Pull (`pipeline/fetch.ts`, no model)

- `yt-dlp` lists the channel's latest 30 uploads. It lists by channel ID, because Theo's handle has changed before.
- For each new video it downloads the auto-captions (`cache/subs/<id>.en.json3`) and metadata (`<id>.info.json`).
- It writes `data/videos/<id>.json`: title, date, duration, chapters, and what the description template gives. That's the sponsors' `soydev.link` URLs, the sources, a blurb and the editor.
- Metadata for the past week's uploads is fetched again on every run, so title edits show up. Captions are never replaced once cached, because the digests are checked against them.
- **Failure modes:**
  - yt-dlp gets nothing: the run fails, so a broken yt-dlp can't pass for a quiet week.
  - A video still has no captions a day after it was first listed: it's held.

### 2. Segment (`pipeline/segment.ts`, Opus 5.5, about 20¢)

- The model gets the transcript as `[seconds] text` lines (about one per 20 s, from `transcriptLines` in `common.ts`), the chapter titles, the glossary and the topic registry.
- It returns segments that cover the video end to end. Each segment has:
  - a title and summary
  - a `kind`: content, sponsor, intro or outro
  - topic slugs
  - `things`: named products and people
  - `claims`: facts, opinions and predictions
- It also returns Theo's take on each sponsor (paid, invested, or in a video he's reacting to).
- **Topics are controlled.** The model may only use slugs from `data/topics.yaml`. If nothing fits it proposes `new:<slug>`, which holds the video until a human adds or renames the topic. This keeps the topic pages from splintering.
- **The narrowest topic wins.** After the model answers, `normalizeTopics` (in `common.ts`) drops a broad topic when a narrower one is on the same segment (`harnesses` gives way to `claude-code`, `codex` or `mcp`; `other-models` and `open-weights-and-local` give way to a lab's own topic), and a head-to-head across labs keeps only `model-comparisons`. `pnpm retag` applies the same rules, and `pnpm check` warns if a published segment breaks them.
- **Names are controlled too.** `data/glossary.yaml` maps caption misspellings to real names (captions write "Soul" for Sol). It goes into every prompt that reads a transcript.

### 3. Digest (`pipeline/digest.ts`, Opus 5.5)

- The model gets the full transcript plus the segments. Segments alone have already lost detail.
- The prompt is assembled at run time from `DIGEST-RULES.md`, plus the hand-reviewed digests as examples. So editing the rules file changes the next digest, with no code change.
- It returns:
  - `tldr`: the one-liner
  - `watch`: the skim or skip advice
  - `summary`: a paragraph
  - 5 to 10 `points`, each with `lead`, `text`, a timestamp `t` and a markdown `detail`
- Digests marked `reviewed: true` are never regenerated in bulk. `--force` only overwrites one if you name its id.

### 4. Check (`pipeline/check.ts`, free)

Check is the only gate before publishing. It runs in a few seconds.

- **Errors** (always hold):
  - a schema doesn't match
  - segments have gaps or overlaps
  - a topic is unknown
  - a timestamp is outside the video
  - an arc has a broken link
- **Warnings** (also hold, except for the benign ones below):
  - style rules: em dashes, filler words, colon setups, "not X, but Y". Text inside quotation marks is skipped, since those are Theo's words.
  - a figure or quote that isn't in the captions near its timestamp
  - a one-liner over 126 characters (the longest of the published ones)
- **Benign warnings** don't hold: a missing sponsor link, a point count outside 5 to 10, or a figure that is in the captions but more than 4 minutes from its point.
- **Expect false positives from the number check.** Captions spell numbers in ways the matcher doesn't know: "three hundred fifty thousand" for $350k, "37" for $3,700, "80 and $100,000". A held video is usually one of these. Read `cache/held/<id>.md`, compare with the captions, then release it.

### 5. Commit or hold (`pipeline/sync.ts`)

- **Passed:** the video's files are committed as one commit, `Add <date> <title>`.
- **Failed:** the files move to `cache/held/<id>/`, so `data/` always equals what's published, and the reasons go in `cache/held/<id>.md`. Later runs skip it until you act on it:
  - `pnpm sync --release <id>` publishes it as it stands (after you've read it, or fixed the JSON).
  - `pnpm sync --retry <id>` throws it away and regenerates it on this run (costs another model call).

### 6. Topic arcs (`pipeline/arcs.ts`, Opus 5.5, cents per topic)

- Each topic page opens with a "where things stand" paragraph, built from that topic's segment summaries and claims, oldest first.
- An arc records the latest video it covers (`through`), plus a hash per video:
  - A newer video is appended to the paragraph.
  - An older, removed or re-segmented video makes it rebuild from scratch.
- Links in the paragraph are written `[Sep 22](videoId@start)` and become real URLs at build time. `check` verifies that every link lands on a moment from that topic, with the right date.
- Topics with `style: joke` (like `model-picks`) or `style: mantra` become dated lists instead of a paragraph. Topics with `from: [slugs]` are derived: they gather other topics' moments, and the segmenter never sees them.
- An arc that fails its check is reverted and held in `cache/held/arcs/<slug>.md` until you delete that file.

### 7. Related moments (`pipeline/embed.ts`, OpenAI, fractions of a cent)

- Every content segment is embedded with `text-embedding-3-small`.
- Vectors live in `cache/index.db` (`node:sqlite`), keyed by `<videoId>@<start>` with a content hash, so only new or changed segments cost anything.
- **Sorry about the second provider.** Needing both an Anthropic and an OpenAI key is laziness, not design. Anthropic has no embeddings API, an OpenAI key was what was on hand, and nobody has bothered to simplify it. It's known over-complexity, lol. A local embedding model would remove the second key if it ever annoys someone enough.
- The output is `data/related.json`: for each segment, the most similar segments in other videos with cosine similarity of at least 0.5. These are the "related" links under each segment.

### 8. Phrases (`pipeline/phrases.ts`, free)

Regexes from `data/phrases.yaml` ("peace nerds", "I was wrong", ...) run over every published video's captions. Only the video id and second are stored, never caption text. The site doesn't publish transcripts, which matters for staying on good terms with Theo.

### 9. Build and push

`pnpm build` runs the Astro build and a Pagefind search index into `site/dist`. Sync then pushes to GitHub. Nothing deploys from the push yet (see `PLAN.md`).

## The site

- `site/src/lib/data.ts` loads and joins everything in `data/`. Pages never read files themselves.
- Pages:
  - `/`: the feed, grouped by month with a timeline rail (loads in two parts, see below)
  - `/v/<id>/`: the digest, the full segment outline (folded), and the YouTube player beside them, which every timestamp on the site plays in (`/v/<id>/?t=<seconds>`)
  - `/topics/` and `/topics/<slug>/`: the arc paragraph, then every dated moment
  - `/topics/` is grouped by company, then theme (`group:` in topics.yaml)
  - `/phrases/`: catchphrases, his most-used words and the swear jar, each with its own page to share (`/phrases/<slug>/`)
  - `/predictions/`: every claim tagged as a prediction, newest first
  - `/mentions/`: products, projects and people from `data/links.yaml`, labs first with model families collapsed
  - `/sponsors/`: every paid read with Theo's take, and the companies he's disclosed investing in
  - `/about/` and `/feed.xml` (Atom)
  - `/search/`: Pagefind over every page; works only after a build, not in `pnpm dev`
  - Topics, mentions and sponsors share a sort bar (A–Z, most videos, latest), remembered per page
- `components/Digest.astro` and `components/Segment.astro` are shared by all of them.
- `layouts/Base.astro` holds the chrome and the keyboard script (j/k, o, O, /, ?), described in `DIGEST-RULES.md`.
- Every internal link goes through `href()`, so `BASE_PATH` can move the site into a subfolder.

### How the home feed stays fast

The feed has every digest on one page so the browser's find (Cmd+F) covers all of them. With 500+ videos that was 3.5 MB of HTML, and a refresh waited on downloading it and laying all of it out. Paging it would have broken Cmd+F, so it loads in two parts instead, and every video still ends up in the page:

1. **The newest ~30 videos are in `/` itself** (whole months, about 320 KB), so the page draws almost at once. `feedFirst` in `lib/data.ts` picks them.
2. **Each older year is its own static page, `/feed/<hash>/<year>/`** (`pages/feed/[key]/[year].astro`). `/` has a plain "Older: 2025" link to each. A script in `pages/index.astro` fetches every year straight after the first paint (all at once, not on scroll), takes the videos out of each page's `[data-feed-part]` and puts them where the link was. Without JS, or if a fetch fails, the links just work as links. The year pages are `noindex` and left out of Pagefind and the sitemap, because the video pages carry the same digests.
3. **`<hash>` lets those pages be cached forever.** It is a hash of the videos, the topics and every file in `site/src` (`feedKey`), so it changes only when their content could. `site/public/_headers` serves `/feed/*` as `immutable`, like the hashed CSS: browsers don't even ask again on refresh, and only the small `/` is re-downloaded. Identical rebuilds give the same hash.
4. **Off-screen videos skip layout.** `section.video > .v-body` has `content-visibility: auto` (`styles/digest.css`), so the browser lays out and paints a video only near the screen, but it is still real text that find-in-page searches. `contain-intrinsic-size: auto 420px` is the guessed height until a video has been drawn once. It sits on the inner `.v-body` because it clips, and the selected-video accent bar is drawn outside the section.

Things that exist because of this, and break if removed:
- **The `feed:more` event.** `index.astro` fires it when the older years are in. `Base.astro` (j/k list and click handlers) and the rail script (which sections to watch) rescan on it.
- **Scroll restore on refresh.** The browser restores the scroll position before the older years arrive, when the page is still too short, so `index.astro` saves `scrollY` on `pagehide` and restores it once they are in (`history.scrollRestoration = "manual"`). A `#v-<id>` link to an older video is scrolled to then as well.
- **Settling long jumps.** A j/k step or a rail link far down the page lands off target, because the videos above it take their real height as they render. `select()` in `Base.astro` jumps instantly when the target is more than three screens away and corrects for a few frames until it stays put.

Worth knowing: Cloudflare currently sends no `ETag` or `Last-Modified` on HTML, so a refresh of `/` downloads it in full (320 KB) instead of getting a 304 "not modified" reply. If a refresh feels slow again, check that first (`curl -sI https://t3dw.joshka.net/`). The tuning knob is `FIRST_VIDEOS` in `lib/data.ts`.

## Hand-edited files

These files are where human judgement goes in:

| File | What it controls | When you touch it |
| --- | --- | --- |
| `DIGEST-RULES.md` | Every prompt's rules, and the site's look | New feedback on style or structure |
| `data/topics.yaml` | Which topic pages exist, and their section on `/topics/` (`group:`) | A `new:` proposal holds a video |
| `data/glossary.yaml` | Name corrections in every prompt | `sync --report` lists unknown names |
| `data/links.yaml` | Links for products and people Theo mentions ("Mentioned" line, `/mentions/`); a `match:` regex collapses a model family | `sync --report` lists names in 3+ videos with no link |
| `data/phrases.yaml` | Catchphrase patterns (`per: video` for words said many times a video) | Adding a phrase (check its hits first; describe it neutrally) |
| `data/segments/<id>.json` | A video's segments and sponsor list | The segmenter mislabels a sponsor (a garbled name, a paid plan as an investment) |
| `data/digests/<id>.json` | A single digest | Fixing a mistake. Set `reviewed: true` so it's never regenerated |

After adding a topic, `pnpm retag <slug>` tags existing segments with it. It reads only the segment summaries, so it's cheap. The next `pnpm arcs` then builds the topic's page.

## Running it on a schedule

`pnpm sync` is designed to run unattended, twice a day.

- **Before the run:** it refuses to start if `data/` has uncommitted changes, and it takes `cache/sync.lock`.
- **Exit codes:** 0 means all good. 1 means something new was held or a step failed. That's the scheduler's cue to tell someone. The log's final summary has one `HELD` or `FAIL` line per problem.
- **Credentials:** `ANTHROPIC_API_KEY` (or an `ant auth` profile) and `OPENAI_API_KEY` from the environment.
- **yt-dlp:** keep it up to date (`mise upgrade yt-dlp` before each run), because YouTube changes break old versions.
- **Weekly upkeep:** `pnpm sync --report` lists held videos and arcs, proposed topics and names the glossary lacks. Those lists are the whole job.

The current setup is a T3 Code scheduled task on Josh's VM. It upgrades yt-dlp, runs sync with keys from a local config directory, and posts a summary of new videos or held items to a thread. That config is deliberately kept out of the repo.

## Costs, roughly

- **Per video:**
  - segment: about 20¢ (measured)
  - digest: 15 to 25¢ (estimate)
  - arcs: a few cents to about $1 per run, depending on how many topics the video touches
  - embeddings: negligible
- **Per month:** about $10 to $15 at Theo's pace of about five videos a week.
- **Rebuild:** redoing everything from scratch (223 videos) would cost on the order of $100. Don't `--force` in bulk.

## Where to look when...

| Symptom | Look at |
| --- | --- |
| A video is missing from the site | `cache/held/<id>.md`, then `cache/sync-last.log` |
| The run failed with nothing held | the `FAIL` lines in `cache/sync-last.log`. A pull failure is usually yt-dlp: upgrade it |
| A name is garbled in digests | add it to `data/glossary.yaml`, then fix or `--force <id>` the affected digests |
| A topic page reads wrong | `data/arcs/<slug>.json`. `pnpm arcs --force <slug>` rebuilds it |
| Style drifted | `DIGEST-RULES.md`. Change the rule there, and the prompts follow |
| A layout bug | `site/src/styles/digest.css` (the reasons for each choice are in the comments) |
