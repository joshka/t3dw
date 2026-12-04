# Contributing

Thanks for helping. The three most useful contributions need no API keys, only a text editor and the captions or the video.

The quickest way to report a mistake is the "Something not quite right? Open an issue" link under any video's digest. It opens an issue with the video and its digest file already filled in. Add the timestamp and what Theo actually says.

## Fix a digest

Digests live in `data/digests/<videoId>.json`. The video ID is the part after `/v/` in the site's URL, or after `youtu.be/` on YouTube.

1. Edit the text that's wrong: `tldr`, `watch`, `summary`, or a point's `lead`, `text` or `detail`. A point's `t` is the second it links to.
2. Set `"reviewed": true` in the same file. That stops the pipeline from regenerating your fix the next time it reruns digests.
3. In the pull request, give the timestamp (m:ss) that backs the change and what he says there. A fix with a timestamp is easy to check. One without has to wait for someone to watch the video.

Write in the style of [`DIGEST-RULES.md`](DIGEST-RULES.md), mainly its Writing and "Avoid AI-sounding prose" sections. Say what happened with the concrete names and numbers, and don't add anything he doesn't say.

Segment summaries in `data/segments/<videoId>.json` can be fixed the same way. Keep each segment's `start` and `end` as they are.

## Add a name to the glossary

Auto-captions mishear names ("Opus 55" for Opus 5.5, "Soul" for Sol). [`data/glossary.yaml`](data/glossary.yaml) lists the correct spelling, what each one is, and how captions get it wrong. Every model that reads a transcript is given it, so one entry fixes future videos.

```yaml
models:
  GPT-6.1 Sol: OpenAI model. Captions write "Soul", "61 Soul". It is Sol, never Soul.
```

Add the name under the closest group. Existing digests don't change until they're regenerated, so if one already has the wrong name, fix that digest too.

To give a product, project or person a link on video pages and `/mentions/`, add it to [`data/links.yaml`](data/links.yaml) under its group. Only add a URL you've opened and checked.

## Propose a topic

Topics are the pages under `/topics/`, each following what Theo has said about one subject across videos. The registry is [`data/topics.yaml`](data/topics.yaml):

```yaml
claude-code:
  title: Claude Code
  about: One sentence on what the topic covers, which the segmenter reads when tagging.
  group: Anthropic
```

Open an issue or a pull request with the slug, title, `about` line, and two or three videos it would cover. A new topic only reaches older videos when someone with API keys runs `pnpm retag <slug>`, so say if you've seen it come up in a run of videos.

## Check your change

```sh
mise install && pnpm install
pnpm check -- <videoId>    # schemas, style rules, and numbers and quotes against the captions
pnpm build                 # the site, to look at your change
```

`pnpm check` compares numbers and quotes against the captions, which are only on the machine that ran the pipeline. Without them it skips those checks quietly, and they're run when your pull request is reviewed. See the [README](README.md) to run the site locally.

## Code and pipeline changes

[`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md) explains the pipeline and [`AGENTS.md`](AGENTS.md) lists every command and the architecture. Regenerating data needs an Anthropic key and an OpenAI key (for embeddings). Open an issue first for anything large.

By contributing you agree your changes are licensed like the rest of the repo: MIT for code, CC BY 4.0 for `data/`.
