// Everything search indexes, one record per thing a result should point at: each content segment (a moment), each
// video's digest and each topic's arc. The search-index integration feeds this to Pagefind after the build, so
// results come from the data, not from scraping page chrome (related links, timestamps, nav).
import { arcFor, fmt, href, isContent, topicTimeline, topics, videos } from "../lib/data";

export type SearchRecord = { url: string; content: string; meta: Record<string, string> };

// Pieces end in a full stop so excerpts that span two of them still read as sentences.
const join = (parts: string[]) => parts.filter(Boolean).map((p) => p.trim().replace(/([^.!?:])$/, "$1.")).join("\n");
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>]/g, "");

export function GET() {
  const records: SearchRecord[] = [];
  for (const v of videos) {
    const video = { vid: v.id, vtitle: v.title, date: v.date };
    if (v.digest) {
      const d = v.digest;
      records.push({
        url: href(`/v/${v.id}/`),
        content: plain(join([d.tldr, d.summary, ...d.points.map((p) => `${p.lead} ${p.text}`)])),
        meta: { ...video, type: "video", title: v.title, tldr: d.tldr },
      });
    }
    for (const s of v.segments.filter(isContent)) {
      records.push({
        url: href(`/v/${v.id}/#t-${s.start}`),
        // title and names last: the result shows the title already, so the excerpt should start with the summary
        content: join([s.summary, ...s.claims.map((c) => c.text), s.title, s.things.join(", ")]),
        meta: { ...video, type: "moment", title: s.title, t: String(s.start), time: fmt(s.start) },
      });
    }
  }
  for (const t of topics) {
    const arc = arcFor(t.slug);
    const count = topicTimeline(t.slug).length;
    if (!count) continue;
    records.push({
      url: href(`/topics/${t.slug}/`),
      content: plain(join([t.about, arc?.text ?? "", t.title])),
      meta: { type: "topic", title: t.title, count: String(count) },
    });
  }
  return new Response(JSON.stringify(records));
}
