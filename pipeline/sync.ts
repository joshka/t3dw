// Bring the site up to date: pull new uploads, then segment, digest and check each one, commit each video that passes,
// update arcs and related moments, build, and push. A video that fails is held, never the whole run.
//
//   pnpm sync                 the normal run (twice a day on the VM)
//   pnpm sync --no-push       commit locally, don't push
//   pnpm sync --batch         new videos through the Message Batches API (half price; can take hours), e.g. a backfill
//   pnpm sync --dry           show what would run, no API calls, no commits
//   pnpm sync --release <id>  publish a held video as it stands in cache/held/<id>/ (after you've read or fixed it)
//                             (held before its digest was written: writes the digest and checks it like a new one)
//   pnpm sync --retry <id>    drop a held video's files and regenerate it on this run
//   pnpm sync --report        held videos and arcs, proposed topics, names the glossary doesn't know (no run)
//
// Held work lives in cache/held/: <id>.md says why, <id>/ has the files, arcs/<slug>.md for a rejected arc.
// A held video or arc is skipped on later runs until it's released or retried, so a bad one costs nothing twice.
// The run exits 1 when it holds something new or a step fails, so the scheduler can notify.
//
// It publishes to origin/main from `main` or from a detached HEAD, which is how jj leaves a colocated checkout. A run
// that was killed leaves its lock behind; the next one finds it and carries on from the files already in data/.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { DATA, ROOT, SEGMENTS } from "./common.ts";

const HELD = join(ROOT, "cache", "held");
const HELD_ARCS = join(HELD, "arcs");
const LOCK = join(ROOT, "cache", "sync.lock");
const VIDEOS = join(DATA, "videos");
const DIGESTS = join(DATA, "digests");
const ARCS = join(DATA, "arcs");
// a video's files: what gets committed together, or held together
const FILES = { video: VIDEOS, segments: SEGMENTS, digest: DIGESTS } as const;
// check warnings that don't hold a video. A figure said elsewhere in the video (often a recap, or a few minutes after
// the point starts) is printed for review but published; a figure missing from the captions entirely still holds.
const BENIGN = [/no sponsor link found/, /^no digest$/, /^\d+ points \(guideline is/, /is in the captions but not within 4 min/];

const { values: opts } = parseArgs({
  options: {
    "no-push": { type: "boolean" },
    dry: { type: "boolean" },
    "skip-arcs": { type: "boolean" }, // a backfill in stages: publish videos now, rebuild the arcs once at the end
    release: { type: "string", multiple: true, default: [] },
    retry: { type: "string", multiple: true, default: [] },
    report: { type: "boolean" },
    days: { type: "string", default: "7" },
    limit: { type: "string", default: "30" },
    batch: { type: "boolean" }, // segment and digest the new videos through the Message Batches API first (half price, slower)
    since: { type: "string" }, // with a large --limit, a backfill: older listed uploads are left out
  },
});

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

/** Run a command in the repo, echoing its output, and return it. */
function run(cmd: string, args: string[], { quiet = false } = {}) {
  if (!quiet) console.log(`$ ${cmd === process.execPath ? "node" : cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (!quiet && out.trim()) console.log(out.trimEnd().replace(/^/gm, "  "));
  return { ok: r.status === 0, out: r.error ? String(r.error) : out };
}
/** The line of a failed step's output that says why: its last error line, not a trailing "Node.js v26" banner. */
const reason = (out: string) => {
  const lines = out.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.findLast((l) => /^(error|fatal|\w*Error)\b|^yt-dlp failed/i.test(l)) ?? lines.at(-1) ?? "";
};
const node = (script: string, args: string[] = [], o?: { quiet?: boolean }) => run(process.execPath, [join("pipeline", script), ...args], o);
const git = (...args: string[]) => {
  const r = run("git", args, { quiet: true });
  if (!r.ok) throw new Error(`git ${args.join(" ")} failed:\n${r.out}`);
  return r.out.trim();
};

/** Changed paths under `path` as [status, path], e.g. [" M", "data/arcs/x.json"]. Untrimmed: the status column starts with a space. */
const changes = (path: string) =>
  run("git", ["status", "--porcelain", "--untracked-files=all", "--", path], { quiet: true })
    .out.split("\n")
    .flatMap((l) => (l.length > 3 ? [[l.slice(0, 2), l.slice(3)] as const] : []));

/** pnpm check for these ids, split into this video's problems and the arc problems. */
function check(ids: string[]) {
  const r = node("check.ts", ["--json", "--", ...ids], { quiet: true });
  let parsed: { errors: string[]; warnings: string[] };
  try {
    parsed = JSON.parse(r.out.trim().split("\n").at(-1)!);
  } catch {
    const crashed = () => [`error: check crashed: ${r.out.trim().split("\n").slice(-5).join(" ")}`];
    return { problems: crashed, arcProblems: crashed };
  }
  const lines = [...parsed.errors.map((e) => `error: ${e}`), ...parsed.warnings.map((w) => `warning: ${w}`)];
  const pick = (prefix: string) =>
    lines.flatMap((l) => {
      const [level, rest] = [l.slice(0, l.indexOf(": ")), l.slice(l.indexOf(": ") + 2)];
      if (!rest.startsWith(`${prefix}: `)) return [];
      const msg = rest.slice(prefix.length + 2);
      return BENIGN.some((re) => re.test(msg)) ? [] : [`${level}: ${msg}`];
    });
  return { problems: (id: string) => pick(id), arcProblems: (slug: string) => pick(`arc ${slug}`) };
}

const heldIds = () => (existsSync(HELD) ? readdirSync(HELD).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []);
const heldArcs = () => (existsSync(HELD_ARCS) ? readdirSync(HELD_ARCS).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []);

function hold(id: string, step: string, reasons: string[], known?: { title: string; date: string }) {
  const dir = join(HELD, id);
  mkdirSync(dir, { recursive: true });
  for (const [name, from] of Object.entries(FILES)) if (existsSync(join(from, `${id}.json`))) renameSync(join(from, `${id}.json`), join(dir, `${name}.json`));
  const v = existsSync(join(dir, "video.json")) ? readJson(join(dir, "video.json")) : (known ?? { title: "?", date: "?" });
  writeFileSync(
    join(HELD, `${id}.md`),
    `# ${id}: ${v.title} (${v.date})\n\nHeld ${now()} at ${step}. https://youtu.be/${id}\n\n## Reasons\n\n${reasons.map((r) => `- ${r.replaceAll("\n", "\n  ")}`).join("\n")}\n\n` +
      `## Next\n\n- Read or fix the files in cache/held/${id}/, then \`pnpm sync --release ${id}\` to publish them as they are.\n` +
      `- Or \`pnpm sync --retry ${id}\` to throw them away and regenerate.\n` +
      `- A \`new:<slug>\` topic needs adding to data/topics.yaml (or renaming in segments.json) first.\n`,
  );
  console.log(`HELD ${id} at ${step}: ${reasons[0]}`);
  heldLines.push(`HELD ${id} "${v.title}" at ${step}: ${reasons.map((x) => x.split("\n")[0]).join("; ")} (cache/held/${id}.md)`);
}

function commitVideo(id: string, note = "") {
  const paths = Object.values(FILES).map((d) => join(d, `${id}.json`)).filter(existsSync);
  const v = readJson(join(VIDEOS, `${id}.json`));
  git("add", "--", ...paths);
  git("commit", "-q", "-m", `Add ${v.date} ${v.title}${note}`, "-m", `https://youtu.be/${id}\nPublished by pnpm sync.`, "--", ...paths);
  console.log(`committed ${id}: ${v.title}`);
}

// ---------- report ----------

if (opts.report) {
  const since = new Date(Date.now() - Number(opts.days) * 864e5).toISOString().slice(0, 10);
  const section = (title: string, rows: string[]) => console.log(`\n## ${title}\n\n${rows.length ? rows.join("\n") : "(none)"}`);
  section(
    "Held videos",
    heldIds().map((id) => {
      const md = readFileSync(join(HELD, `${id}.md`), "utf8");
      const first = md.match(/^- (.*)$/m)?.[1] ?? "";
      return `- ${md.split("\n")[0].replace(/^# /, "")}\n  ${md.match(/^Held .*? at \S+/m)?.[0]}; ${first}`;
    }),
  );
  section("Held arcs", heldArcs().map((s) => `- ${s}: ${readFileSync(join(HELD_ARCS, `${s}.md`), "utf8").match(/^- (.*)$/m)?.[1] ?? ""}`));
  // proposed topics, from held segments (published ones can't carry new: slugs, check holds them)
  const proposed = new Map<string, Set<string>>();
  for (const id of heldIds()) {
    const f = join(HELD, id, "segments.json");
    if (!existsSync(f)) continue;
    for (const s of readJson(f).segments) for (const t of s.topics) if (t.startsWith("new:")) proposed.set(t, (proposed.get(t) ?? new Set()).add(id));
  }
  section("Proposed topics", [...proposed].map(([t, ids]) => `- ${t.slice(4)} (${[...ids].join(", ")})`));
  // names in recent segments that the glossary doesn't mention
  const glossary = readFileSync(join(DATA, "glossary.yaml"), "utf8").toLowerCase();
  const unknown = new Map<string, Set<string>>();
  for (const f of readdirSync(SEGMENTS)) {
    const { video, segments } = readJson(join(SEGMENTS, f));
    if (video.date < since) continue;
    for (const s of segments) for (const t of s.things as string[]) if (!glossary.includes(t.toLowerCase())) unknown.set(t, (unknown.get(t) ?? new Set()).add(video.id));
  }
  section(
    `Names not in the glossary (videos since ${since})`,
    [...unknown].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).map(([t, ids]) => `- ${t} (${ids.size} video${ids.size > 1 ? "s" : ""})`),
  );
  console.log("\nMost names are fine as captioned. Add one to data/glossary.yaml only when captions garble it.");
  // names in 3+ videos, mentioned again lately, with no data/links.yaml entry (and not in its _skip list)
  const linkGroups = parseYaml(readFileSync(join(DATA, "links.yaml"), "utf8")) as Record<string, Record<string, string | { url: string; aliases?: string[] }> | string[]>;
  const known = new Set<string>(((linkGroups._skip as string[]) ?? []).map((n) => n.toLowerCase()));
  for (const [g, entries] of Object.entries(linkGroups))
    if (!g.startsWith("_")) for (const [k, v] of Object.entries(entries as Record<string, string | { aliases?: string[] }>)) for (const n of [k, ...(typeof v === "object" ? (v.aliases ?? []) : [])]) known.add(n.toLowerCase());
  const rules = Object.entries(linkGroups).flatMap(([g, entries]) =>
    g.startsWith("_") ? [] : Object.values(entries as Record<string, string | { match?: string }>).flatMap((v) => (typeof v === "object" && v.match ? [new RegExp(v.match, "i")] : [])),
  );
  // models aren't linked: the glossary's models section, and versioned model names it doesn't list
  // (glossary.yaml is read as text everywhere, so take the "  Name:" keys under its models: block)
  const modelsBlock = readFileSync(join(DATA, "glossary.yaml"), "utf8").match(/^models:\n((?:[ #].*\n|\n)*)/m)?.[1] ?? "";
  for (const [, n] of modelsBlock.matchAll(/^  ([^:#\n]+):/gm)) known.add(n.trim().toLowerCase());
  const isModel = (t: string) => /^(Opus|Sonnet|Haiku|Fable|Mythos|GPT|Gemini|Grok|Composer|Kimi|GLM|DeepSeek|Qwen|Llama|Codex|MiniMax|Mistral|Muse)\b.*\d/i.test(t);
  const seen = new Map<string, { vids: Set<string>; recent: boolean }>();
  for (const f of readdirSync(SEGMENTS)) {
    const { video, segments } = readJson(join(SEGMENTS, f));
    for (const s of segments) {
      if (["sponsor", "intro", "outro"].includes(s.kind)) continue;
      for (const t of s.things as string[]) {
        if (known.has(t.toLowerCase()) || rules.some((re) => re.test(t)) || isModel(t)) continue;
        const e = seen.get(t) ?? { vids: new Set(), recent: false };
        e.vids.add(video.id);
        e.recent ||= video.date >= since;
        seen.set(t, e);
      }
    }
  }
  section(
    `Names in 3+ videos with no link (mentioned since ${since})`,
    [...seen].filter(([, e]) => e.recent && e.vids.size >= 3).sort((a, b) => b[1].vids.size - a[1].vids.size || a[0].localeCompare(b[0])).map(([t, e]) => `- ${t} (${e.vids.size} videos)`),
  );
  console.log("\nAdd a checked URL to data/links.yaml, or the name to its _skip list.");
  process.exit(0);
}

// ---------- the run ----------

// one run at a time: the timer and a manual run shouldn't race on git
mkdirSync(join(ROOT, "cache"), { recursive: true });
let interrupted = false; // the last run was killed, so its unfinished work may still be in data/
try {
  writeFileSync(LOCK, `${process.pid} ${now()}\n`, { flag: "wx" });
} catch {
  const [pid] = readFileSync(LOCK, "utf8").split(" ");
  let alive = true;
  try {
    process.kill(Number(pid), 0);
  } catch (e) {
    alive = (e as NodeJS.ErrnoException).code !== "ESRCH"; // EPERM: alive, just not ours
  }
  if (alive) {
    console.error(`another sync is running (pid ${pid}); remove ${LOCK} if it isn't`);
    process.exit(1);
  }
  interrupted = true;
  writeFileSync(LOCK, `${process.pid} ${now()}\n`);
}
process.on("exit", () => existsSync(LOCK) && readFileSync(LOCK, "utf8").startsWith(`${process.pid} `) && unlinkSync(LOCK));

const failures: string[] = [];
const newlyHeld: string[] = [];
// one line per new hold with every reason, printed under the summary so the reasons are never only mid-log
const heldLines: string[] = [];
let commits = 0;

// Where commits go. jj detaches HEAD, so there's no upstream branch to ask git about: compare with origin/main itself.
// On any other branch the run commits there and leaves publishing to whoever is working on it.
const MAIN = "origin/main";
const branch = run("git", ["symbolic-ref", "--short", "-q", "HEAD"], { quiet: true }).out.trim(); // "" when detached
const publishes = (branch === "" || branch === "main") && run("git", ["remote", "get-url", "origin"], { quiet: true }).ok;
const count = (...args: string[]) => Number(git("rev-list", "--count", ...args));
const ahead = () => count(`${MAIN}..HEAD`);

/** Fetch, then put this checkout's unpublished commits on top of origin/main. Returns why it couldn't, or "". */
function catchUp(): string {
  const fetched = run("git", ["fetch", "-q", "origin", "main"]);
  if (!fetched.ok) return `git fetch failed: ${reason(fetched.out)}`;
  // a detached HEAD can sit on anything; only commits this script made may go to main without a look
  const others = branch === "" ? ahead() - count("--grep=Published by pnpm sync", `${MAIN}..HEAD`) : 0;
  if (others) return `${others} unpublished commit${others > 1 ? "s" : ""} here not made by pnpm sync; publish or move them first (git log ${MAIN}..HEAD)`;
  if (!count(`HEAD..${MAIN}`)) return "";
  const r = ahead() ? run("git", ["rebase", "-q", "--autostash", MAIN]) : run("git", ["merge", "-q", "--ff-only", "--autostash", MAIN]);
  if (r.ok) return "";
  run("git", ["rebase", "--abort"], { quiet: true });
  return `couldn't put this checkout on top of ${MAIN}: ${r.out.trim()}`;
}

if (!opts.dry) {
  const dirty = git("status", "--porcelain", "--", "data");
  if (dirty && interrupted) console.log(`the last run was interrupted; carrying on from what it left in data/:\n${dirty}`);
  else if (dirty) {
    console.error(`data/ has uncommitted changes; commit or discard them first:\n${dirty}`);
    process.exit(1);
  }
  if (publishes) {
    const problem = catchUp();
    if (problem) {
      console.error(`FAIL ${problem}`);
      process.exit(1);
    }
  } else console.log(`on ${branch ? `branch ${branch}` : "a checkout with no origin"}: committing here, not publishing`);
}

// releases: the held files as they stand, gated on errors only (the warnings are what you reviewed)
for (const id of opts.release!) {
  const dir = join(HELD, id);
  if (!existsSync(join(dir, "segments.json"))) {
    failures.push(`release ${id}: nothing held in cache/held/${id}/`);
    continue;
  }
  if (opts.dry) {
    console.log(`would release ${id}`);
    continue;
  }
  for (const [name, to] of Object.entries(FILES)) if (existsSync(join(dir, `${name}.json`))) renameSync(join(dir, `${name}.json`), join(to, `${id}.json`));
  let errors = check([id]).problems(id).filter((p) => p.startsWith("error:"));
  // held at the segment check (a new: topic, now added or renamed): the digest was never written, so write it
  // now and gate it like a fresh one, warnings included, since nobody has read it yet
  if (!errors.length && !existsSync(join(DIGESTS, `${id}.json`))) {
    const r = node("digest.ts", ["--", id]);
    errors = r.ok ? check([id]).problems(id) : [`error: digest failed: ${r.out.trim().split("\n").slice(-3).join(" ")}`];
    if (errors.length) {
      hold(id, "release digest", errors);
      newlyHeld.push(id);
      continue;
    }
  }
  if (errors.length) {
    hold(id, "release", errors);
    failures.push(`release ${id}: ${errors[0]}`);
    continue;
  }
  commitVideo(id, " (released after review)");
  commits++;
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(HELD, `${id}.md`), { force: true });
}
for (const id of opts.retry!) {
  if (opts.dry) console.log(`would retry ${id}`);
  else rmSync(join(HELD, id), { recursive: true, force: true }), rmSync(join(HELD, `${id}.md`), { force: true });
}

// pull: new uploads -> cache/subs and data/videos
if (!opts.dry) {
  const r = node("fetch.ts", ["--limit", opts.limit!, ...(opts.since ? ["--since", opts.since] : [])]);
  if (!r.ok) failures.push(`pull: ${r.out.split("\n").find((l) => l.startsWith("yt-dlp failed")) ?? reason(r.out)}`);
  // listed for a day with no captions: hold it so you hear about it once, not never (or on every run)
  for (const m of r.out.matchAll(/^NO_CAPTIONS (\S+) (\S+) ?(.*)$/gm)) {
    const [, id, since, title] = m;
    if (heldIds().includes(id)) continue;
    hold(id, "pull", [`no English auto-captions since ${since} (captions turned off, still processing, or yt-dlp can't read them); \`pnpm sync --retry ${id}\` once they exist`], { title: title || "?", date: "?" });
    newlyHeld.push(id);
  }
  // fetch rewrites data/videos for held videos too; their copy lives in cache/held
  for (const id of heldIds()) rmSync(join(VIDEOS, `${id}.json`), { force: true });
  // metadata changes for published videos (a description edit, a fetch.ts fix)
  const changed = changes(VIDEOS).filter(([st]) => st === " M").map(([, p]) => p);
  if (changed.length) {
    git("commit", "-q", "-m", "Refresh video metadata", "-m", "Published by pnpm sync.", "--", ...changed);
    commits++;
  }
}

// new = metadata but no segments, not held, oldest first so history reads in order. Segments git doesn't know about are
// an interrupted run's: segment.ts and digest.ts keep files that exist, so finishing that video isn't paid for twice.
const unfinished = new Set(changes(SEGMENTS).filter(([st]) => st === "??").map(([, p]) => p.replace(/^.*\/|\.json$/g, "")));
const held = new Set(heldIds());
const fresh = readdirSync(VIDEOS)
  .map((f) => f.replace(".json", ""))
  .filter((id) => (!existsSync(join(SEGMENTS, `${id}.json`)) || unfinished.has(id)) && !held.has(id))
  .sort((a, b) => readJson(join(VIDEOS, `${a}.json`)).date.localeCompare(readJson(join(VIDEOS, `${b}.json`)).date));
console.log(fresh.length ? `new videos: ${fresh.join(" ")}` : "no new videos");
if (held.size) console.log(`held, skipped: ${[...held].join(" ")} (pnpm sync --report)`);

// --batch: one batch of segmentations, then one of digests for those whose segments pass; the loop below then finds the
// files in place, checks and commits them, and makes live calls only for requests the batch failed
if (opts.batch && fresh.length && !opts.dry) {
  node("segment.ts", ["--batch", "--", ...fresh]);
  const passing = fresh.filter((id) => existsSync(join(SEGMENTS, `${id}.json`)) && !check([id]).problems(id).length);
  if (passing.length) node("digest.ts", ["--batch", "--", ...passing]);
}

for (const id of opts.dry ? [] : fresh) {
  const holdHere = (step: string, reasons: string[]) => (hold(id, step, reasons), newlyHeld.push(id));
  let r = node("segment.ts", ["--", id]);
  if (!r.ok) {
    holdHere("segment", [`segment failed: ${r.out.trim().split("\n").slice(-3).join(" ")}`]);
    continue;
  }
  // check the segments before paying for a digest: unknown or proposed topics, gaps
  let problems = check([id]).problems(id);
  if (problems.length) {
    holdHere("segment check", problems);
    continue;
  }
  r = node("digest.ts", ["--", id]);
  if (!r.ok) {
    holdHere("digest", [`digest failed: ${r.out.trim().split("\n").slice(-3).join(" ")}`]);
    continue;
  }
  problems = check([id]).problems(id);
  if (problems.length) {
    holdHere("check", problems);
    continue;
  }
  commitVideo(id);
  commits++;
}

// arcs: append the new videos to their topics (held arcs stay skipped until their .md is deleted)
const topics = Object.keys(parseYaml(readFileSync(join(DATA, "topics.yaml"), "utf8")));
const arcSlugs = topics.filter((s) => !heldArcs().includes(s));
if (opts.dry) {
  node("arcs.ts", ["--dry", ...arcSlugs]);
} else if (opts["skip-arcs"]) {
  console.log("arcs skipped (--skip-arcs); the next run without it updates them");
} else {
  const r = node("arcs.ts", arcSlugs);
  if (!r.ok) failures.push(`arcs: ${reason(r.out)}`);
  const touched = changes(ARCS).map(([, p]) => p.replace(/^data\/arcs\/|\.json$/g, ""));
  const { arcProblems } = check([]);
  for (const slug of touched) {
    const problems = arcProblems(slug);
    if (!problems.length) continue;
    const file = join(ARCS, `${slug}.json`);
    const rejected = readJson(file).text;
    if (git("ls-files", "--", file)) git("checkout", "--", file);
    else unlinkSync(file);
    mkdirSync(HELD_ARCS, { recursive: true });
    writeFileSync(
      join(HELD_ARCS, `${slug}.md`),
      `# arc ${slug}\n\nHeld ${now()}. The previous version stays published.\n\n## Reasons\n\n${problems.map((p) => `- ${p}`).join("\n")}\n\n` +
        `## Rejected text\n\n${rejected}\n\n## Next\n\nFix the cause (segments, topics.yaml), then delete this file; the next run rebuilds the arc.\n`,
    );
    newlyHeld.push(`arc ${slug}`);
    console.log(`HELD arc ${slug}: ${problems[0]}`);
    heldLines.push(`HELD arc ${slug}: ${problems.join("; ")} (cache/held/arcs/${slug}.md)`);
  }
}

// related moments
if (!opts.dry) {
  const r = node("embed.ts");
  if (!r.ok) failures.push(`embed: ${reason(r.out)}`);
  // catchphrases: captions only, no model calls
  const ph = node("phrases.ts", [], { quiet: true });
  if (!ph.ok) failures.push(`phrases: ${reason(ph.out)}`);
  const paths = [ARCS, join(DATA, "related.json"), join(DATA, "phrases.json")];
  git("add", "--", ...paths);
  if (git("diff", "--cached", "--name-only", "--", ...paths)) {
    git("commit", "-q", "-m", "Update arcs, related moments and phrases", "-m", "Published by pnpm sync.", "--", ...paths);
    commits++;
  }
}

// build as the last gate before pushing: Cloudflare builds the same thing
// also push commits an earlier run couldn't (a network blip at push time)
if (!opts.dry && (commits || (publishes && ahead()))) {
  const build = () => run("pnpm", ["--silent", "build"], { quiet: true });
  let r = build();
  if (r.ok && publishes && !opts["no-push"]) {
    // main may have moved during the run (a merged PR): catch up, and build again if that changed anything
    const before = git("rev-parse", "HEAD");
    const problem = catchUp();
    if (!problem && git("rev-parse", "HEAD") !== before) r = build();
    const p = !problem && r.ok ? run("git", ["push", "-q", "origin", "HEAD:main"]) : null;
    if (problem) failures.push(`push: ${problem}`);
    else if (p && !p.ok) failures.push(`push: ${p.out.trim()}`);
  }
  if (!r.ok) failures.push(`build failed, not pushing:\n${r.out.trim().split("\n").slice(-15).join("\n")}`);
}

console.log(`\n${commits} commit${commits === 1 ? "" : "s"}, ${newlyHeld.length} newly held${newlyHeld.length ? ` (${newlyHeld.join(", ")})` : ""}, ${failures.length} failure${failures.length === 1 ? "" : "s"}`);
for (const h of heldLines) console.log(h);
for (const f of failures) console.log(`FAIL ${f}`);
process.exit(failures.length || newlyHeld.length ? 1 : 0);
