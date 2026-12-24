# Video digest rules

Rules for turning Theo's (t3.gg) YouTube videos into a skimmable digest. Collected while iterating on the first digest (2026-11-10). Add new rules as they come up.

## Reader

- Josh skims diagonally. He reads the one-liners, opens a few points, and jumps to the video for the rest.
- The digest replaces watching. It should say what happened and what was claimed, so nobody has to watch to find out.

## Structure (per video)

1. **Title** linking to the video.
2. **One-line summary.** One sentence, about 100 characters at most, with the main outcome or claim. Bold.
3. **Meta line.** Length · upload date · what to watch or skim and why (e.g. "Skim 23:01–29:00 for the subscription limit math"). Use "Skip" when nothing in it is worth watching.
4. **Summary paragraph.** 4–6 sentences telling what happened (see Writing).
5. **Points.** 5–8 `<details>` items. The `<summary>` is one point and ends with a timestamp link. Expanding it shows the detail. The 5–8 count is a guideline, not a hard limit: a dense video can have 9 or 10 if each one earns its place.

## Sponsors and attribution

- Every video shows its sponsor in one muted line under the meta line, linked with Theo's own `soydev.link` URL so clicks count for him.
- The line carries Theo's take, since his honest opinion of tools he uses is the value: "Theo uses it:" with his concrete first-hand claim, or "The read:" with what the read claims when he only lists features. It ends with a `▶` link to the read.
- Products he says he invested in get a "Disclosure:" line. Sponsors inside a video he is reacting to are not his and aren't shown.
- Each video page ends with credits: Theo and his channel, the editor from the description, and his sources. The link to the video on YouTube is in the meta line, once.

## Points

- The summary line is a full short sentence in bold, followed by a plain detail: `**Don't use Max for code.** Max effort scores lower on coding than High or XHigh`.
- The summary line should be enough without expanding. The expanded part holds what a reader picks out to read more on: numbers, a quote, related timestamps.
- If a point has nothing more to say, leave the expanded part empty rather than padding it.
- At most one or two direct quotes per video, only where his exact wording matters.
- Each point links to where he *starts* making it. Extra moments go inside the expanded part as `[mm:ss](link)`.
- Skip sponsor segments and filler.

## Writing

- Tell the story. Start with what happened or what was claimed, with the concrete facts. Never describe the video itself: no "An essay arguing…", "A reaction to…", "A full tour of…", "Theo reads…".
- Name concrete things. "PewDiePie released Ajax, a small fine-tuned model that runs locally in Odysseus", not "a reaction to PewDiePie's model".
- Don't be clickbaity or coy. If there's a verdict, state it.
- Give his conclusion as a plain sentence at the end of the paragraph.
- Fix garbled auto-caption names when the context makes it clear (e.g. "Opus 55" → Opus 5.5).
- Don't add anything that isn't in the transcript.

## Avoid AI-sounding prose

- No em dashes. Use a period, a comma, or a new sentence.
- No colon setups ("His verdict:", "The fix:", "What made it work:", "Result:").
- No "not X, but Y" or "X, not Y" contrasts.
- No tidy closing lines or morals.
- No filler words: plainly, genuinely, truly, crucially, notably.
- No groups of three unless there really are three things.
- No invented labels or catchy names for points ("Blockers become hills"). Say the literal thing.
- No "▶ Key takeaway" style headings or emoji decoration.
- No words about the site's own tone or feelings ("affectionate", "made with love"). Say what it is.

## Topic arcs

- Each topic page opens with a "where things stand" paragraph: 4 to 7 sentences in date order, ending with his current position.
- Each date appears once, as the link to the moment behind the claim ("On [Sep 22](…) he…"). A later moment from a video already dated is linked by its time in the video ("at [23:10](…)"). No links tacked onto sentence ends.
- Say when he changed his mind, with both dates. Don't invent reasons or links between moments.
- Topics covered by a single video get no arc; it would repeat that video's digest.
- The arc prompt uses the Writing and Avoid sections above, so editing those changes arcs too.

## Running jokes and mantras

- Some things Theo says are a bit, not a position: he crowns the best model, then hates it a week later and crowns another, and he leans into that for effect. Those pages (`style: joke` in topics.yaml) are a dated list, not a paragraph, written to be read with a smile: one short line per verdict or reversal, with the dates and the flip doing the work. Observe, never criticize or mock him (Josh, 2026-11-18: "best model, 1 hour later I hated it, here's the best model").
- A joke list may open with one setup line, may drop in a two- or three-word aside now and then (Never mind. Back again.), and ends on his current position, with a dry kicker only when one fits. Vary kickers across pages; the same "until the next release" on every page reads like a template.
- Mantras (`style: mantra`) are things he keeps telling his audience, like being decent to maintainers and not harassing people he disagrees with. Same dated list, written straight: one line stating the principle, then each time he says it.
- Most joke pages are derived from the serious topics, so they show only the moments their lines link to, with links to the full topics. The serious arcs stay serious; the joke pages sit in their own section of the topics index.
- Only what's in the videos counts. "Touch grass" was suggested as a mantra but isn't said in any 2026 video, so there's no page for it.

## Layout

- The site is Astro (`site/`); styles live in `site/src/styles/digest.css`.
- Every page shares the feed's frame (92rem: the content column plus the timeline rail), so the header never moves between pages, and every page's content column is the feed's list column (Josh, 2026-11-20: the whole site should be the main page's width).
- Keep the list column wide (68rem at 15px). The feed's timeline rail only shows when the list keeps about 60rem beside it (from 1360px wide); narrower, the list wins. Every page works from 320px up: on phones the nav scrolls sideways in one row instead of wrapping. Josh prefers long lines for lists because the part that matters is in the first few words, so point lines should mostly fit on one line.
- Only running prose is narrower: the expanded detail (~46rem) and the summary paragraph (~52rem).
- Points have a marker column: a blue `›` (rotates when open) means there's more to read, and a grey `·` means the line is complete.
- Point lines that wrap stay aligned under their text. Expanded detail is indented to the same text edge, with a thin rule on its left.
- Timestamps are small, grey and don't wrap (`▶ 12:34`).
- Colours: dark `#121417` background with `#e8eaed` text; light `#fbfbfc` with `#16181c`. One blue accent.
- Every entry on the list pages (phrases, mentions, sponsors, predictions, stats) can be linked to: a muted `#` appears after it on hover (always on touchscreens), as in `/phrases/#crash-out`. The link selects the entry and opens it if it folds. Keep the ids stable, since people share them (Josh, 2026-12-23). A phrase's `#` goes to its own page instead, `/phrases/crash-out/`, because link previews never see what follows a `#`: the page gives a shared link its own title and card (the count, and its dots by month). Old `/phrases/#crash-out` links still work.
- A phrase's moments are a dot timeline, one dot for each time, stacked by month, not a list of dates: a date alone says nothing about the moment (Josh, 2026-12-23). A dot plays its clip and carries on from there. The videos, with their titles, are in a fold beneath.
- Each phrase has a "play all" that plays every time he says it, oldest first, cut to the sentence around it, in a small player docked in the corner. Clips always play through YouTube's player, never as rehosted video (Josh, 2026-12-23).

## Video page

- The summary is the point of the site, so it comes first and the video sits beside it, never above it. Text on the left; on the right the player, its segments, related videos and topics, which stay in view while the text scrolls (Josh, 2026-12-18).
- Play links and timestamps anywhere on the site play on the video's own page, at that moment, instead of going to YouTube.
- Under the player, a small window scrolls through the segments and rests on the previous, current and next ones. "Show all" makes it taller.
- The video starts small. "Wider video" puts it across the top with the segments beside it, pinned while the text scrolls under. Only CSS changes: moving the player in the page would restart it.
- The segments in full are folded behind one line at the end of the points, and open when a link points into them.
- Say each thing once. What's playing is highlighted in the segment window only; in the text just its timestamp turns blue. The bar in the margin is the keyboard selection, not playback.
- Nothing is "now" until something plays. Until then the player is a still, muted in colour because thumbnails are made to shout, and nothing else loads from YouTube.
- Under 960px there is one column: the player comes after the points and, once played, stays in view at the bottom or top of the window.

## Keyboard

- On a video page, `p` plays and pauses, and `[`/`]` play the previous or next segment.
- `j`/`k` move between videos. The selected video gets a blue bar in the left margin and scrolls to the top.
- `o` or Enter expands or collapses every point in the selected video. `O` does the whole page. `?` shows the keys.
- Clicking inside a video also selects it, so the keys carry on from wherever you clicked.
- Selection and scrolling are one thing: scrolling selects the block at the top of the screen, and j/k or a click selects and scrolls to it.
- The timeline rail on the feed highlights the selected video. Clicking a rail entry selects that video.

## Visual hierarchy

Every style choice should have a reason. The page should read in this order (reasons are in `digest.css`):

1. **Video title.** Largest text and the only coloured text, so scanning down the page lands on titles. A big gap and a rule above it separate videos.
2. **One-liner.** Full brightness, medium weight, slightly larger than body, right under the title.
3. **Meta line.** Small and muted. The watch/skim range is a little brighter because it's the actionable part.
4. **Summary paragraph.** Body size, dimmer, narrower, more line spacing. It's for reading, not scanning.
5. **Points.** Bold lead at full brightness and the rest of the line dimmer, so scanning picks up the leads. Tight spacing keeps the list as one unit.
6. **Expanded detail.** Smaller and dimmer again, indented to the text edge with a rule.
7. **Timestamps.** Smallest and muted; they turn blue on hover.

Big gaps separate videos; small gaps group the parts within one video.

## Process

- Transcripts: `yt-dlp --write-auto-subs --sub-format json3`, converted to `[seconds] text` lines about every 20 seconds.
- Edit files with read-then-write steps that can't empty the file. A script once opened the markdown for writing before reading it and erased it.
- After any layout change, check the page in a real browser (light and dark, with a point opened) before saying it works.

## Storage

- `cache/` holds the raw captions and an embedding cache (`cache/index.db`, `node:sqlite`). It can be rebuilt, and git ignores it.
- Commit: segment and label JSON, digests, related-moment links. Don't commit: raw transcripts or embeddings.
- Embeddings use OpenAI `text-embedding-3-small` (Anthropic has no embeddings API). There is no fallback; reruns are free from the cache.
- Secrets come from the environment (`OPENAI_API_KEY`; Anthropic via `ant auth` or `ANTHROPIC_API_KEY`). Never write keys into the project.
- Names: `data/glossary.yaml` lists canonical names and their caption misspellings (e.g. GPT-6.1 Sol, never "Soul"). Every prompt that reads a transcript includes it. Add names there when a new one shows up garbled.
- Model choice: Opus 5.5 for every model step (segment, digest, arcs, verify). Tested against Haiku and Sonnet on 2026-11-10: Haiku dropped or lumped facts, Sonnet reversed one claim, Opus had no slips and extracted the most claims. No Fable; Josh doesn't want Fable time spent on this without a strong benefit.
- Repo holds shared information only. Machine-specific setup (schedulers, keychain entries, local paths) stays out of it.
- Selection markers (current video, timeline entry) are straight bars, never rounded.
