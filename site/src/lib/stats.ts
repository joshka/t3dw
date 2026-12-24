// The /stats/ page: charts computed at build time from the committed data, drawn as inline SVG strings.
// No model calls and no client JS: every number comes from segments, phrases.json, links.yaml or the model-picks arc.
import { arcFor, groupId, href, isContent, mentionIndex, mentionsIn, phrases, topics, videoById, videos, type Video } from "./data";

/** Wraps chart marks in a link to the page behind them (topic, video moment, mention). */
const link = (to: string, inner: string) => `<a href="${href(to)}">${inner}</a>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r1 = (n: number) => Math.round(n * 10) / 10;
const C = (i: number) => `var(--c${(i % 6) + 1})`;
const topicTitle = (slug: string) => topics.find((t) => t.slug === slug)?.title ?? slug;

// Oldest first; months run from the first video to the newest.
const asc = [...videos].reverse();
const monthOf = (v: Video) => v.date.slice(0, 7);
// A month the newest video leaves mostly unrecorded (before the 25th) would read as a slump, so monthly charts stop before it.
const newest = asc.at(-1)!.date;
export const months = [...new Set(asc.map(monthOf))].filter((m) => m !== newest.slice(0, 7) || +newest.slice(8) >= 25);
const byMonth = months.map((m) => asc.filter((v) => monthOf(v) === m));
const inRange = (d: string) => months.includes(d.slice(0, 7));
const hoursByMonth = byMonth.map((vs) => vs.reduce((a, v) => a + v.duration / 3600, 0));
const mi = (d: string) => months.indexOf(d.slice(0, 7));
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
export const span = `${monthLabel(months[0])} to ${monthLabel(months.at(-1)!)}`;
export const videoCount = videos.length;

// Shared drawing helpers. Charts share a 700-unit-wide viewBox; text sizes are in those units.
const svg = (h: number, body: string, label: string, w = 700) =>
  `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const text = (x: number, y: number, s: string | number, a = "") => `<text x="${r1(x)}" y="${r1(y)}" ${a}>${esc(String(s))}</text>`;
const path = (pts: [number, number][]) => "M" + pts.map(([x, y]) => `${r1(x)},${r1(y)}`).join("L");
const monthAxis = (x: (i: number) => number, y: number, every = 3) =>
  months.map((m, i) => (i % every === 0 ? text(x(i), y, monthLabel(m), `text-anchor="${i ? "middle" : "start"}"`) : "")).join("");
const legend = (items: string[]) => `<p class="legend">${items.map((n, i) => `<span><i style="background:${C(i)}"></i>${esc(n)}</span>`).join("")}</p>`;
const gridY = (vals: number[], y: (v: number) => number, x0: number, x1: number, fmt = (v: number) => String(v)) =>
  vals.map((v) => `<line x1="${x0}" x2="${x1}" y1="${r1(y(v))}" y2="${r1(y(v))}" class="grid"/>` + text(x0 - 6, y(v) + 3, fmt(v), `text-anchor="end"`)).join("");

/** Rough rendered width of an 11px label, for keeping labels apart. */
const textW = (s: string, size = 11) => s.length * size * 0.58;
const overlaps = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

const phrase = (slug: string) => phrases.phrases.find((p) => p.slug === slug);

/** Topic river: minutes of content per month for the 7 topics with the most airtime. */
export const river = (() => {
  const own = topics.filter((t) => !t.from && !t.style).map((t) => t.slug);
  const mins = new Map(own.map((t) => [t, months.map(() => 0)]));
  byMonth.forEach((vs, i) => {
    for (const v of vs) for (const s of v.segments.filter(isContent)) for (const t of s.topics) { const m = mins.get(t); if (m) m[i] += (s.end - s.start) / 60; }
  });
  const top = [...mins].sort((a, b) => b[1].reduce((x, y) => x + y) - a[1].reduce((x, y) => x + y)).slice(0, 7);
  const H = 230, x = (i: number) => 10 + (i * 680) / (months.length - 1);
  const stacks = months.map((_, i) => { let a = 0; return top.map(([, m]) => { const b = a; a += m[i]; return [b, a]; }); });
  const max = Math.max(...stacks.map((s) => s.at(-1)![1]));
  const y = (v: number) => H - (v / max) * (H - 8);
  const areas = top.map(([slug], j) => {
    const upper = stacks.map((s, i) => [x(i), y(s[j][1])] as [number, number]);
    const lower = stacks.map((s, i) => [x(i), y(s[j][0])] as [number, number]).reverse();
    return link(`/topics/${slug}/`, `<path d="${path([...upper, ...lower])}Z" fill="${C(j)}" opacity=".85"><title>${esc(topicTitle(slug))}: open the topic</title></path>`);
  });
  return svg(H + 22, areas.join("") + monthAxis(x, H + 16), "Minutes of airtime per month by topic") + legend(top.map(([s]) => topicTitle(s)));
})();

/** Lab share: percentage of each quarter's videos that mention a lab or one of its products (links.yaml groups). */
export const labShare = (() => {
  const labs = ["Anthropic", "OpenAI", "Google"];
  const q = (d: string) => `${d.slice(0, 4)} Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`;
  const quarters = [...new Set(asc.map((v) => q(v.date)))];
  const groups = new Map(asc.map((v) => [v.id, new Set(mentionsIn(v).map((m) => m.m.group))]));
  const series = labs.map((l) => quarters.map((qq) => { const vs = asc.filter((v) => q(v.date) === qq); return (100 * vs.filter((v) => groups.get(v.id)!.has(l)).length) / vs.length; }));
  const x = (i: number) => 40 + (i * 560) / (quarters.length - 1), y = (v: number) => 200 - v * 1.85;
  // end labels, nudged apart so lines that finish together don't overprint
  const labelY: number[] = [];
  labs.map((_, j) => j).sort((a, b) => series[b].at(-1)! - series[a].at(-1)!).forEach((j, k, order) => {
    const want = y(series[j].at(-1)!) + 4;
    labelY[j] = k ? Math.max(want, labelY[order[k - 1]] + 14) : want;
  });
  const lines = series.map((s, j) =>
    `<path d="${path(s.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${C(j)}" stroke-width="3"/>` +
    s.map((v, i) => link(`/mentions/#${groupId(labs[j])}`, `<circle cx="${r1(x(i))}" cy="${r1(y(v))}" r="3.5" fill="${C(j)}"><title>${labs[j]}, ${quarters[i]}: ${Math.round(v)}%</title></circle>`)).join("") +
    text(x(quarters.length - 1) + 10, labelY[j], labs[j], `class="strong" style="fill:${C(j)}"`));
  const axis = quarters.map((qq, i) => text(x(i), 222, qq, `text-anchor="middle"`)).join("");
  return svg(230, gridY([0, 50, 100], y, 40, 600, (v) => `${v}%`) + lines.join("") + axis, "Share of videos mentioning each lab per quarter");
})();

/** Model picks: the dated entries of the model-picks arc, coloured by lab, alternating above and below a timeline. */
export const modelPicks = (() => {
  const arc = arcFor("model-picks");
  if (!arc) return "";
  const MODEL = /\b(Opus [\d.]+|Sonnet [\d.]+|Haiku [\d.]+|Fable(?: [\d.]+)?|GPT-[\d.]+(?: Codex| Sol)?|o\d(?:-mini)?|Gemini [\d.]+(?: Pro| Flash)?|Grok [\d.]+|Kimi \w+|Codex|Claude Code)\b/;
  const lab = (m: string) => (/opus|sonnet|haiku|fable|claude/i.test(m) ? 0 : /gemini/i.test(m) ? 2 : /grok|kimi/i.test(m) ? 3 : 1);
  const picks = [...arc.text.matchAll(/^- \[[^\]]+\]\(([^@)]+)@(\d+)\) (.*)$/gm)].flatMap(([, id, start, said]) => {
    const v = videoById.get(id), m = said.match(MODEL);
    return v ? [{ id, start, date: v.date, model: m?.[1] ?? "?", said, lab: lab(m?.[1] ?? "") }] : [];
  });
  const t0 = +new Date(`${months[0]}-01`), t1 = +new Date(`${months.at(-1)}-28`);
  const x = (d: string) => 20 + ((+new Date(d) - t0) / (t1 - t0)) * 660;
  // each label takes the nearest free slot, alternating above and below the line
  const placed: number[][] = [], levels = [60, 108, 44, 124, 28, 140, 12, 156];
  const marks = picks.map((p, i) => {
    const X = x(p.date), w = textW(p.model) + 6;
    const order = i % 2 ? [...levels.slice(1), levels[0]] : levels;
    const Y = order.find((ly) => !placed.some((b) => overlaps([X - w / 2, ly - 11, X + w / 2, ly + 3], b))) ?? order[0];
    placed.push([X - w / 2, Y - 11, X + w / 2, Y + 3]);
    const up = Y < 82;
    return `<line x1="${r1(X)}" x2="${r1(X)}" y1="82" y2="${up ? Y + 4 : Y - 11}" class="grid"/>` + link(`/v/${p.id}/#t-${p.start}`,
      `<circle cx="${r1(X)}" cy="82" r="6" fill="${C(p.lab)}"><title>${esc(`${p.date}: ${p.said}`)}</title></circle>` +
      text(X, Y, p.model, `text-anchor="middle" class="strong"`));
  });
  return svg(185, `<line x1="20" x2="680" y1="82" y2="82" class="axis"/>` + marks.join("") + monthAxis((i) => x(`${months[i]}-01`), 180, 6), "Every model Theo has named his favourite") +
    legend(["Anthropic", "OpenAI", "Google", "Other labs"]);
})();

/** Where phrases land: each phrase's hits by position in the video, in 20 bins from start to end. */
export const phrasePosition = (() => {
  const slugs = ["peace-nerds", "sponsor-break", "let-me-know", "i-was-wrong", "hot-take", "crash-out"].filter((s) => phrase(s)?.hits.length);
  // each label links to that phrase on /phrases/, where every hit is listed
  const rows = slugs.map((slug, r) => {
    const p = phrase(slug)!, bins = Array(20).fill(0);
    for (const h of p.hits) { const v = videoById.get(h.id); if (v) bins[Math.min(19, Math.floor((h.t / v.duration) * 20))]++; }
    const max = Math.max(...bins);
    return link(`/phrases/#${slug}`, text(150, r * 32 + 22, p.label.length > 26 ? p.label.slice(0, 25) + "…" : p.label, `text-anchor="end"`)) +
      bins.map((n, i) => `<rect x="${158 + i * 26.5}" y="${r * 32 + 6}" width="24" height="22" rx="3" fill="${n ? "var(--c1)" : "var(--faint)"}" opacity="${n ? r1(0.15 + (0.85 * n) / max) : 1}"><title>${esc(p.label)}: ${n} in the ${i * 5}-${i * 5 + 5}% stretch</title></rect>`).join("");
  });
  const h = slugs.length * 32 + 24;
  return svg(h, rows.join("") + text(158, h - 4, "start of video") + text(688, h - 4, "end", `text-anchor="end"`), "Where in a video each phrase is said");
})();

/** Phrase showdowns: running totals of each phrase with a versus (phrases.yaml) against its rival. */
export const showdowns = phrases.phrases.filter((p) => p.versus && phrase(p.versus)).map((p) => {
  const pair = [p, phrase(p.versus!)!];
  const runs = pair.map((q) => { let c = 0; return byMonth.map((vs) => (c += q.hits.filter((h) => vs.some((v) => v.id === h.id)).length)); });
  const max = Math.max(...runs.flat()), x = (i: number) => 10 + (i * 560) / (months.length - 1), y = (v: number) => 190 - (v / max) * 175;
  const body = runs.map((run, j) =>
    `<path d="${path(run.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${C(j ? 0 : 1)}" stroke-width="3"/>` +
    text(x(months.length - 1) + 8, y(run.at(-1)!) + 4, `${pair[j].label} ${run.at(-1)}`, `class="strong" style="fill:${C(j ? 0 : 1)}"`)).join("");
  return { slug: p.slug, title: `${p.label} vs ${pair[1].label}`, chart: svg(215, body + monthAxis(x, 210, 6), `${p.label} against ${pair[1].label}, running count`) };
});

/** Arrival curves: cumulative videos mentioning each product, for the most-mentioned coding tools and products. */
export const arrivals = (() => {
  const pick = ["Claude Code", "Codex", "Cursor", "T3 Chat", "Convex", "Bun"];
  const rows = pick.map((n) => mentionIndex.find((e) => e.m.name === n)).filter((e) => !!e);
  const runs = rows.map((e) => { const by = months.map(() => 0); for (const h of e.hits) if (inRange(h.v.date)) by[mi(h.v.date)]++; let c = 0; return by.map((n) => (c += n)); });
  const max = Math.max(...runs.flat()), x = (i: number) => 40 + (i * 640) / (months.length - 1), y = (v: number) => 205 - (v / max) * 195;
  const lines = runs.map((run, j) => link(`/mentions/#${rows[j].m.slug}`, `<path d="${path(run.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${C(j)}" stroke-width="3"><title>${esc(rows[j].m.name)}: ${run.at(-1)} videos</title></path>`)).join("");
  return svg(230, gridY([0, Math.round(max / 2), max], y, 40, 680) + lines + monthAxis(x, 225), "Cumulative videos mentioning each product") + legend(rows.map((e) => e.m.name));
})();

/** Sponsor calendar: one tick per paid read for the 12 sponsors with the most reads. */
export const sponsorCalendar = (() => {
  const reads = new Map<string, Video[]>();
  for (const v of asc.filter((v) => inRange(v.date))) for (const s of v.sponsors ?? []) if (s.relation === "paid") reads.set(s.name, [...(reads.get(s.name) ?? []), v]);
  const top = [...reads].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  const t0 = +new Date(`${months[0]}-01`), t1 = +new Date(`${months.at(-1)}-28`);
  const x = (d: string) => 110 + ((+new Date(d) - t0) / (t1 - t0)) * 580;
  const rows = top.map(([name, vs], r) =>
    text(102, r * 20 + 15, `${name} (${vs.length})`, `text-anchor="end"`) + `<line x1="110" x2="690" y1="${r * 20 + 10}" y2="${r * 20 + 10}" class="grid"/>` +
    vs.map((v) => link(`/v/${v.id}/`, `<rect x="${r1(x(v.date) - 1.2)}" y="${r * 20 + 3}" width="2.6" height="14" fill="${C(r)}"><title>${esc(`${name}: ${v.title} (${v.date})`)}</title></rect>`)).join(""));
  const h = top.length * 20 + 24;
  return svg(h, rows.join("") + monthAxis((i) => x(`${months[i]}-01`), h - 4, 6), "Paid sponsor reads over time");
})();

/** Hype vs. reality: per topic, how many videos it appears in against minutes per appearance. */
export const hype = (() => {
  const own = topics.filter((t) => !t.from && !t.style);
  const pts = own.map((t) => {
    const vs = asc.filter((v) => v.segments.some((s) => isContent(s) && s.topics.includes(t.slug)));
    const min = vs.reduce((a, v) => a + v.segments.filter((s) => isContent(s) && s.topics.includes(t.slug)).reduce((b, s) => b + (s.end - s.start) / 60, 0), 0);
    return { t, n: vs.length, per: vs.length ? min / vs.length : 0, min };
  }).filter((p) => p.n >= 5);
  const maxN = Math.max(...pts.map((p) => p.n)), maxP = Math.ceil(Math.max(...pts.map((p) => p.per)) / 5) * 5;
  const x = (n: number) => 40 + (n / maxN) * 620, y = (v: number) => 250 - (v / maxP) * 235;
  // label the outliers: most videos, longest per appearance, fewest of both
  const label = new Set([...pts].sort((a, b) => b.n - a.n).slice(0, 3).concat([...pts].sort((a, b) => b.per - a.per).slice(0, 3), [...pts].sort((a, b) => a.min - b.min).slice(0, 2)).map((p) => p.t.slug));
  const boxes: number[][] = [];
  const dots = pts.map((p) => {
    const X = x(p.n), Y = y(p.per), w = textW(p.t.title);
    // try right of the dot, then left, then above and below; drop the label if all collide
    const tries = (p.n > maxN * 0.8 ? [[-9, 4, "end"], [9, 4, "start"]] : [[9, 4, "start"], [-9, 4, "end"]]).concat([[0, -12, "middle"], [0, 18, "middle"]]) as [number, number, string][];
    const fit = label.has(p.t.slug) && tries.map(([dx, dy, a]) => {
      const x0 = a === "end" ? X + dx - w : a === "middle" ? X - w / 2 : X + dx;
      return { dx, dy, a, box: [x0, Y + dy - 11, x0 + w, Y + dy + 3] };
    }).find((t) => t.box[0] >= 0 && t.box[2] <= 700 && !boxes.some((b) => overlaps(t.box, b)));
    if (fit) boxes.push(fit.box);
    return link(`/topics/${p.t.slug}/`, `<circle cx="${r1(X)}" cy="${r1(Y)}" r="${r1(Math.max(3, Math.sqrt(p.min) / 5))}" fill="var(--c1)" opacity=".55"><title>${esc(`${p.t.title}: ${p.n} videos, ${r1(p.per)} min each`)}</title></circle>` +
      (fit ? text(X + fit.dx, Y + fit.dy, p.t.title, `class="strong" text-anchor="${fit.a}"`) : ""));
  });
  const ticks = [0, maxP / 2, maxP];
  return svg(275, gridY(ticks, y, 40, 690, (v) => `${v}m`) + dots.join("") + [0.25, 0.5, 0.75, 1].map((f) => text(x(maxN * f), 270, `${Math.round(maxN * f)} videos`, `text-anchor="middle"`)).join(""),
    "Topics by number of videos against minutes per appearance");
})();

/** Topic transitions: how often one topic's segment is followed by another's in the same video (first topic of each). */
export const transitions = (() => {
  const own = new Set(topics.filter((t) => !t.from && !t.style).map((t) => t.slug));
  const mins = new Map<string, number>();
  for (const v of asc) for (const s of v.segments.filter(isContent)) for (const t of s.topics) if (own.has(t)) mins.set(t, (mins.get(t) ?? 0) + s.end - s.start);
  const top = [...mins].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  const M = top.map(() => top.map(() => 0));
  for (const v of asc) {
    const ss = v.segments.filter((s) => isContent(s) && s.topics.length);
    for (let i = 1; i < ss.length; i++) { const a = top.indexOf(ss[i - 1].topics[0]), b = top.indexOf(ss[i].topics[0]); if (a >= 0 && b >= 0 && a !== b) M[a][b]++; }
  }
  const max = Math.max(...M.flat()), w = 46, ox = 230;
  const cells = top.map((t, i) => text(ox - 8, i * w + 28, topicTitle(t), `text-anchor="end"`) + top.map((u, j) => {
    const n = M[i][j];
    return `<rect x="${ox + j * w}" y="${i * w + 4}" width="${w - 3}" height="${w - 3}" rx="4" fill="${i === j ? "var(--faint)" : "var(--c1)"}" opacity="${i === j ? 0.5 : r1(0.07 + (0.93 * n) / max)}"><title>${esc(`${topicTitle(t)} → ${topicTitle(u)}: ${n}`)}</title></rect>` +
      (i !== j && n >= max * 0.6 ? text(ox + j * w + 21, i * w + 30, n, `text-anchor="middle" class="on-fill"`) : "");
  }).join(""));
  const cols = top.map((t, j) => text(ox + j * w + 21, top.length * w + 18, t.split("-")[0], `text-anchor="middle" style="font-size:9px"`)).join("");
  return svg(top.length * w + 26, cells.join("") + cols, "Which topic follows which within a video");
})();

/** Per-hour rate of a phrase by month. */
const perHour = (slug: string) => { const p = phrase(slug); return byMonth.map((vs, i) => (p ? p.hits.filter((h) => vs.some((v) => v.id === h.id)).length / hoursByMonth[i] : 0)); };

/** Swear jar: swears per hour by month, and the saltiest video by rate. */
export const swearJar = (() => {
  const p = phrase("swear-jar");
  if (!p) return { chart: "", worst: null };
  const rate = perHour("swear-jar"), max = Math.max(...rate);
  const x = (i: number) => 40 + (i * 640) / (months.length - 1), y = (v: number) => 185 - (v / max) * 170;
  const pts = rate.map((v, i) => [x(i), y(v)] as [number, number]);
  const count = new Map<string, number>();
  for (const h of p.hits) count.set(h.id, (count.get(h.id) ?? 0) + 1);
  const [wid, wn] = [...count].filter(([id]) => (videoById.get(id)?.duration ?? 0) > 300).sort((a, b) => b[1] / videoById.get(b[0])!.duration - a[1] / videoById.get(a[0])!.duration)[0];
  const wv = videoById.get(wid)!;
  return {
    chart: svg(210, gridY([0, Math.round(max / 2), Math.round(max)], y, 40, 680) + `<path d="${path([[x(0), 185], ...pts, [x(months.length - 1), 185]])}Z" fill="var(--bad)" opacity=".18"/><path d="${path(pts)}" fill="none" stroke="var(--bad)" stroke-width="3"/>` + monthAxis(x, 205), "Swears per hour of video by month"),
    worst: { id: wid, title: wv.title, n: wn, perMin: r1(wn / (wv.duration / 60)) },
  };
})();

/** Intensifier index: small multiples of each word's uses per hour, by month. */
export const intensifiers = (() => {
  const words = ["insane", "absurd", "genuinely", "hilarious"].filter((s) => phrase(s));
  const rates = words.map(perHour), max = Math.max(...rates.flat());
  const x = (i: number) => 120 + (i * 530) / (months.length - 1);
  const rows = words.map((w, r) => {
    const y = (v: number) => r * 52 + 46 - (v / max) * 40, a = rates[r];
    return text(110, r * 52 + 36, phrase(w)!.label, `text-anchor="end"`) + `<line x1="120" x2="650" y1="${r * 52 + 46}" y2="${r * 52 + 46}" class="grid"/>` +
      `<path d="${path(a.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${C(r)}" stroke-width="2.5"/>` + text(658, y(a.at(-1)!) + 4, `${r1(a.at(-1)!)}/h`);
  });
  const h = words.length * 52 + 26;
  return svg(h, rows.join("") + monthAxis(x, h - 4, 6), "Uses per hour of each intensifier by month");
})();

/** Mood ring: "I love this" against "I hate this" by the topic of the segment each is said in. */
export const moodRing = (() => {
  const tally = new Map<string, [number, number]>();
  ["i-love-this", "i-hate-this"].forEach((slug, k) => {
    for (const h of phrase(slug)?.hits ?? []) {
      const s = videoById.get(h.id)?.segments.find((s) => h.t >= s.start && h.t < s.end);
      for (const t of s?.topics ?? []) { const e = tally.get(t) ?? [0, 0]; e[k]++; tally.set(t, e); }
    }
  });
  const net = ([l, h]: [number, number]) => (l - h) / (l + h);
  const rows = [...tally].filter(([, e]) => e[0] + e[1] >= 12).sort((a, b) => net(b[1]) - net(a[1]));
  const shown = rows.length > 14 ? [...rows.slice(0, 7), ...rows.slice(-7)] : rows;
  const cx = 400;
  const bars = shown.map(([t, [l, h]], i, _, sc = 270 / (l + h)) => link(`/topics/${t}/`,
    `<rect x="${cx}" y="${i * 22 + 4}" width="${r1(l * sc)}" height="16" rx="3" fill="var(--good)"><title>${esc(topicTitle(t))}: loved ${l} times, hated ${h}</title></rect>` +
    `<rect x="${r1(cx - h * sc)}" y="${i * 22 + 4}" width="${r1(h * sc)}" height="16" rx="3" fill="var(--bad)"><title>${esc(topicTitle(t))}: hated ${h} times, loved ${l}</title></rect>` +
    text(cx - h * sc - 6, i * 22 + 16, topicTitle(t), `text-anchor="end"`)));
  const h = shown.length * 22 + 22;
  return svg(h, `<line x1="${cx}" x2="${cx}" y1="0" y2="${h - 18}" class="axis"/>` + bars.join("") + text(cx + 6, h - 4, "“I love this” →") + text(cx - 6, h - 4, "← “I hate this”", `text-anchor="end"`), "Love against hate by topic");
})();

/** Claims ledger: checkable claims per hour of each topic's content, top 10 (topics with at least 2.5 hours). */
export const claims = (() => {
  const own = topics.filter((t) => !t.from && !t.style);
  const rows = own.map((t) => {
    let sec = 0, n = 0;
    for (const v of asc) for (const s of v.segments) if (isContent(s) && s.topics.includes(t.slug)) { sec += s.end - s.start; n += s.claims.length; }
    return { t, sec, n, rate: sec ? n / (sec / 3600) : 0 };
  }).filter((r) => r.sec >= 9000).sort((a, b) => b.rate - a.rate).slice(0, 10);
  const max = rows[0]?.rate ?? 1;
  const bars = rows.map((r, i) => link(`/topics/${r.t.slug}/`, text(250, i * 24 + 16, r.t.title, `text-anchor="end"`) +
    `<rect x="258" y="${i * 24 + 4}" width="${r1((r.rate / max) * 380)}" height="16" rx="3" fill="var(--c3)"><title>${esc(`${r.t.title}: ${r.n} claims in ${r1(r.sec / 3600)} hours`)}</title></rect>` +
    text(264 + (r.rate / max) * 380, i * 24 + 16, `${Math.round(r.rate)}/h`)));
  return svg(rows.length * 24 + 6, bars.join(""), "Claims per hour of each topic");
})();
