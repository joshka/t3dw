// Open Graph cards (1200x630 PNG), rendered at build time with satori (layout -> SVG) and resvg (SVG -> PNG).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import * as fontkit from "fontkit";
import satori from "satori";
import type { Point } from "./data";

const require = createRequire(import.meta.url);
const font = (w: number) => readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${w}-normal.woff2`));
const fonts = [
  { name: "Inter", data: font(400), weight: 400 as const },
  { name: "Inter", data: font(700), weight: 700 as const },
];

// Dark palette from digest.css.
const C = { bg: "#121417", fg: "#e8eaed", fg2: "#b4bac3", mut: "#7f8792", acc: "#8ab4ff", faint: "#262a30" };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : s);
type El = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (El | string)[]): El => ({ type, props: { style, children } });

function measureFont(data: Buffer) {
  const face = fontkit.create(data);
  return (text: string): number => face.glyphsForString(text).reduce((width, glyph) => width + glyph.advanceWidth, 0) / face.unitsPerEm;
}

const regular = measureFont(fonts[0].data);
const bold = measureFont(fonts[1].data);

// Size each line against the same Inter files used by Satori. Keep a readable floor.
function fitted(text: string, width: number, max: number, min: number, measure = regular) {
  const fontSize = Math.max(min, Math.min(max, Math.floor(width / measure(text))));
  return h("div", { width, fontSize, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, text);
}

const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;

export function videoCard(title: string, duration: number, points: Point[]) {
  const blue = "#9ebeff";
  const count = Math.min(5, points.length);
  // Take one complete lead from each part of the digest, preferring those that fit at full size.
  const rows = Array.from({ length: count }, (_, i) => {
    const group = points.slice(Math.floor(i * points.length / count), Math.floor((i + 1) * points.length / count));
    const candidates = group.map(({ t, lead }) => ({ t, lead: lead.replace(/\.$/, "") }));
    return candidates.find(({ lead }) => regular(lead) * 41 <= 646)
      ?? candidates.reduce((a, b) => regular(a.lead) <= regular(b.lead) ? a : b);
  });
  const runtime = clock(duration);
  const heading = bold(title) * 36 <= 768
    ? fitted(title, 768, 52, 36, bold)
    : h("div", { width: 768, fontSize: 36, lineHeight: 1.1, lineClamp: 2 }, title);
  const tree = h("div", { display: "flex", width: "100%", height: "100%", background: "#141721", color: "#f6f7fc", fontFamily: "Inter" },
    h("div", { display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, width: 360, paddingTop: 58, background: "#1e2536" },
      h("div", { display: "flex", fontSize: 90, fontWeight: 700, letterSpacing: "-0.07em" },
        "t3", h("span", { color: blue }, ";"), "dw"),
      h("div", { fontSize: 32, color: "#cfdaef" }, "Theo, but shorter."),
      h("div", { display: "flex", position: "relative", marginTop: 64, fontSize: runtime.length > 5 ? 82 : 98, fontWeight: 700, letterSpacing: "-0.055em", alignItems: "center", justifyContent: "center" },
        runtime, h("div", { position: "absolute", width: "110%", height: 11, background: blue, transform: "rotate(-10deg)" })),
      h("div", { display: "flex", alignItems: "center", gap: 12, fontSize: 41, color: blue, fontWeight: 700 },
        { type: "svg", props: { width: 36, height: 36, viewBox: "0 0 36 36", children: { type: "path", props: { d: "M2 18H32 M19 5L32 18L19 31", fill: "none", stroke: blue, strokeWidth: 4 } } } },
        `${points.length} ${points.length === 1 ? "point" : "points"}`)),
    // Leave the bottom clear for the social network's title overlay.
    h("div", { display: "flex", flexDirection: "column", width: 840, flexShrink: 0, padding: "34px 36px 0" },
      h("div", { display: "flex", height: 100, fontWeight: 700, alignItems: "center" }, heading),
      ...rows.map(({ t, lead }) => h("div", { display: "flex", width: 768, height: 76, alignItems: "center", borderTop: "2px solid #303644" },
        h("div", { width: 122, color: blue, fontSize: t !== null && t >= 6000 ? 29 : 33 }, t === null ? "" : clock(t)),
        fitted(lead, 646, 41, 32)))),
  );
  return renderCard(tree);
}

export async function ogCard({ kicker, title, body }: { kicker: string; title: string; body?: string }) {
  const tree = h(
    "div",
    { width: "100%", height: "100%", boxSizing: "border-box", display: "flex", flexDirection: "column", padding: "64px 72px", background: C.bg, color: C.fg, fontFamily: "Inter", borderTop: `10px solid ${C.acc}` },
    h("div", { display: "flex", justifyContent: "space-between", fontSize: 30, color: C.mut },
      h("span", { fontWeight: 700, color: C.fg }, "t3;dw"),
      h("span", {}, kicker),
    ),
    h("div", { display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 28 },
      h("div", { fontSize: title.length > 60 ? 56 : 68, fontWeight: 700, lineHeight: 1.15, letterSpacing: "-0.02em" }, clip(title, 110)),
      ...(body ? [h("div", { fontSize: 32, lineHeight: 1.4, color: C.fg2 }, clip(body, 190))] : []),
    ),
    h("div", { display: "flex", fontSize: 24, color: C.mut, borderTop: `2px solid ${C.faint}`, paddingTop: 22 }, "too long; didn't watch · unofficial digests of Theo's (t3.gg) videos"),
  );
  return renderCard(tree);
}

async function renderCard(tree: El) {
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts });
  const png = new Resvg(svg).render().asPng();
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
}

// The site mark, "t3;" over "dw" on the dark background: favicon.svg, favicon.ico and apple-touch-icon.png.
// `round` is off for the touch icon, since iOS rounds the corners itself.
export async function iconSvg(size: number, round = true, layout: "stack" | "line" = "stack") {
  const fs = size * (layout === "stack" ? 0.4 : 0.27);
  const span = (text: string, color: string) => h("span", { color }, text);
  const line = (...parts: El[]) => h("div", { display: "flex", fontSize: fs, lineHeight: 0.92 }, ...parts);
  const tree = h(
    "div",
    { width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: C.bg, borderRadius: round ? size / 5 : 0, fontFamily: "Inter", fontWeight: 700, letterSpacing: "-0.04em" },
    ...(layout === "stack"
      ? [line(span("t3", C.fg), span(";", C.acc)), line(span("dw", C.fg))]
      : [line(span("t3", C.fg), span(";", C.acc), span("dw", C.fg))]),
  );
  return satori(tree as never, { width: size, height: size, fonts });
}
export const iconPng = async (size: number, round = true, layout?: "stack" | "line") => new Resvg(await iconSvg(size, round, layout)).render().asPng();

// An .ico holding one PNG image (valid since Windows Vista; every current browser reads it).
export function pngToIco(png: Uint8Array, size: number) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(1, 4); // one image
  head.writeUInt8(size, 6);
  head.writeUInt8(size, 7);
  head.writeUInt16LE(1, 10); // colour planes
  head.writeUInt16LE(32, 12); // bits per pixel
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18); // image offset
  return Buffer.concat([head, png]);
}

// A crown joke's card, laid out like videoCard: the brand and the days since the pick changed on the left, the
// current pick and the ones before it as rows on the right, and the bottom left clear for the title overlay.
export async function crownCard({ crown, reigns }: { crown: string; reigns: { pick: string; date: string; days: number }[] }) {
  const blue = "#9ebeff";
  const now = reigns.at(-1)!;
  const rows = reigns.slice(-5).reverse();
  const when = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const tree = h("div", { display: "flex", width: "100%", height: "100%", background: "#141721", color: "#f6f7fc", fontFamily: "Inter" },
    h("div", { display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, width: 360, paddingTop: 58, background: "#1e2536" },
      h("div", { display: "flex", fontSize: 90, fontWeight: 700, letterSpacing: "-0.07em" }, "t3", h("span", { color: blue }, ";"), "dw"),
      h("div", { fontSize: 32, color: "#cfdaef" }, "Theo, but shorter."),
      h("div", { display: "flex", marginTop: 40, fontSize: String(now.days).length > 2 ? 110 : 140, fontWeight: 700, letterSpacing: "-0.055em", lineHeight: 1 }, String(now.days)),
      h("div", { fontSize: 41, color: blue, fontWeight: 700 }, now.days === 1 ? "day since" : "days since")),
    h("div", { display: "flex", flexDirection: "column", width: 840, flexShrink: 0, padding: "34px 36px 0" },
      h("div", { display: "flex", height: 100, fontWeight: 700, alignItems: "center" }, fitted(`Theo changed his pick for ${crown}`, 768, 44, 30, bold)),
      ...rows.map((r, i) => h("div", { display: "flex", width: 768, height: 76, alignItems: "center", borderTop: "2px solid #303644" },
        h("div", { width: 136, color: blue, fontSize: 33 }, i === 0 ? "now" : when(r.date)),
        h("div", { display: "flex", width: 472, fontSize: 41, fontWeight: i === 0 ? 700 : 400 }, clip(r.pick, 24)),
        h("div", { display: "flex", width: 160, justifyContent: "flex-end", fontSize: 33, color: i === 0 ? blue : "#9aa3b5" }, i === 0 ? "reigning" : `${r.days} ${r.days === 1 ? "day" : "days"}`)))),
  );
  return renderCard(tree);
}

// A phrase's card: the brand and how many times on the left, the phrase and its dots by month on the right (the chart
// on its page), and the bottom clear for the title overlay.
export async function phraseCard({ title, times, videos, of, months }: { title: string; times: number; videos: number; of: number; months: { month: string; shades: number[] }[] }) {
  const blue = "#9ebeff";
  const W = 768, H = 290, GAP = 4;
  const col = W / months.length;
  const most = Math.max(...months.map((m) => m.shades.length));
  // the biggest dots whose tallest month still fits: more to a row as they shrink
  let cell = Math.min(26, col - GAP);
  const across = () => Math.max(1, Math.floor((col - GAP) / cell + 1e-6));
  while (Math.ceil(most / across()) * cell > H) cell -= 0.25;
  const n = across();
  const dots = months.flatMap(({ shades }, m) => shades.map((shade, i) => ({
    type: "circle",
    props: { cx: m * col + (i % n + 0.5) * cell, cy: H - (Math.floor(i / n) + 0.5) * cell, r: cell * 0.42, fill: blue, opacity: shade },
  })));
  const count = times.toLocaleString("en-US");
  const tree = h("div", { display: "flex", width: "100%", height: "100%", background: "#141721", color: "#f6f7fc", fontFamily: "Inter" },
    h("div", { display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, width: 360, paddingTop: 58, background: "#1e2536" },
      h("div", { display: "flex", fontSize: 90, fontWeight: 700, letterSpacing: "-0.07em" }, "t3", h("span", { color: blue }, ";"), "dw"),
      h("div", { fontSize: 32, color: "#cfdaef" }, "Theo, but shorter."),
      h("div", { display: "flex", marginTop: 40, fontSize: count.length > 3 ? 110 : 140, fontWeight: 700, letterSpacing: "-0.055em", lineHeight: count.length > 3 ? 1.27 : 1 }, count),
      h("div", { fontSize: 41, color: blue, fontWeight: 700 }, times === 1 ? "time" : "times")),
    h("div", { display: "flex", flexDirection: "column", width: 840, flexShrink: 0, padding: "34px 36px 0" },
      h("div", { display: "flex", height: 76, fontWeight: 700, alignItems: "center" }, fitted(title, W, 64, 36, bold)),
      h("div", { display: "flex", fontSize: 30, color: "#9aa3b5" }, `in ${videos} of ${of} videos`),
      h("div", { display: "flex", width: W, marginTop: 24, borderBottom: "2px solid #303644" },
        { type: "svg", props: { width: W, height: H, viewBox: `0 0 ${W} ${H}`, children: dots } }),
      h("div", { display: "flex", position: "relative", width: W, height: 36, marginTop: 6, fontSize: 26, color: "#9aa3b5" },
        ...months.flatMap(({ month }, m) => month.endsWith("-01") ? [h("div", { position: "absolute", left: m * col }, month.slice(0, 4))] : []))),
  );
  return renderCard(tree);
}
