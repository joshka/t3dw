// Open Graph cards (1200x630 PNG), rendered at build time with satori (layout -> SVG) and resvg (SVG -> PNG).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";

const require = createRequire(import.meta.url);
const font = (w: number) => readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${w}-normal.woff`));
const fonts = [
  { name: "Inter", data: font(400), weight: 400 as const },
  { name: "Inter", data: font(700), weight: 700 as const },
];

// Dark palette from digest.css.
const C = { bg: "#121417", fg: "#e8eaed", fg2: "#b4bac3", mut: "#7f8792", acc: "#8ab4ff", faint: "#262a30" };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : s);
type El = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (El | string)[]): El => ({ type, props: { style, children } });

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
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts });
  const png = new Resvg(svg).render().asPng();
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
}
