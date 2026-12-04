# t3;dw

*Too long; didn't watch.* An unofficial digest of Theo's ([t3.gg](https://t3.gg)) YouTube videos, live at **[t3dw.joshka.net](https://t3dw.joshka.net)**.

Every video gets a one-line summary, advice on what's worth watching, and a handful of points with timestamp links. Each topic gets a page showing how Theo's position changed over time, and related moments are linked across videos. The site isn't affiliated with Theo. The videos and his words are his, and no transcripts are published.

## Run the site locally (no API keys needed)

The generated data is committed in `data/`, so building the site needs nothing but Node:

```sh
mise install            # Node 26 + pnpm, pinned in mise.toml
pnpm install
pnpm build              # Astro + Pagefind search index into site/dist
pnpm --filter site exec astro preview --port 4321
```

`pnpm dev` also works, but search only works after a build.

## Update the data (needs keys)

```sh
export ANTHROPIC_API_KEY=... OPENAI_API_KEY=...   # needs yt-dlp on the PATH too
pnpm sync --no-push     # pull new uploads, segment, digest, check, commit, arcs, embed, build
```

Yes, two AI providers. OpenAI is only there for embeddings, because that was the key on hand. It's known over-complexity, sorry (lol).

## Docs

- [`docs/HOW-IT-WORKS.md`](docs/HOW-IT-WORKS.md): how the pipeline works, one video from start to finish. Start here.
- [`AGENTS.md`](AGENTS.md): every command, the gotchas, and the architecture in detail.
- [`DIGEST-RULES.md`](DIGEST-RULES.md): how digests are written and how the site looks. The prompts are built from it.
- [`PLAN.md`](PLAN.md): decisions, status and roadmap.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): fix a digest, add a glossary name or propose a topic, no API keys needed.

## Licence

The code is MIT ([`LICENSE`](LICENSE)). The generated digests, segments, arcs and registries in `data/` are CC BY 4.0 ([`data/LICENSE`](data/LICENSE)). The videos, and everything Theo says in them, belong to Theo.
