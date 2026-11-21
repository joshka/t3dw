// Atom feed: one entry per video, newest first, with the one-liner and the summary paragraph.
import type { APIContext } from "astro";
import { href, videos } from "../lib/data";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function GET({ site }: APIContext) {
  const abs = (p: string) => new URL(href(p), site).href;
  const items = videos.filter((v) => v.digest).slice(0, 50);
  const entries = items.map((v) => {
    const d = v.digest!;
    const url = abs(`/v/${v.id}/`);
    return `  <entry>
    <title>${esc(v.title)}</title>
    <link href="${url}"/>
    <id>${url}</id>
    <updated>${v.date}T00:00:00Z</updated>
    <summary>${esc(d.tldr)}</summary>
    <content type="html">${esc(`<p><b>${esc(d.tldr)}</b></p><p>${esc(d.summary)}</p><p><a href="${url}">Digest</a> · <a href="${v.url}">Watch on YouTube</a></p>`)}</content>
  </entry>`;
  });
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>t3;dw</title>
  <subtitle>Unofficial digests of Theo's (t3.gg) YouTube videos</subtitle>
  <link href="${abs("/")}"/>
  <link rel="self" href="${abs("/feed.xml")}"/>
  <id>${abs("/")}</id>
  <updated>${items[0]?.date ?? "2026-01-01"}T00:00:00Z</updated>
  <author><name>t3;dw</name></author>
${entries.join("\n")}
</feed>
`;
  return new Response(xml, { headers: { "Content-Type": "application/atom+xml; charset=utf-8" } });
}
