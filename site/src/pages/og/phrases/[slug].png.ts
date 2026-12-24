import type { APIRoute } from "astro";
import { months, phraseDots, phrases, videosSaying, type Phrase } from "../../../lib/data";
import { phraseCard } from "../../../lib/og";

export const getStaticPaths = () => phrases.phrases.filter((p) => p.hits.length).map((p) => ({ params: { slug: p.slug }, props: { p } }));

export const GET: APIRoute = ({ props }) => {
  const { p } = props as { p: Phrase };
  const dots = phraseDots(p);
  return phraseCard({
    title: p.slug === "swear-jar" ? p.label : `\u201c${p.label}\u201d`, // the jar is a tally, not something he says
    times: p.hits.length,
    videos: videosSaying(p),
    of: phrases.videos,
    months: months.map((month) => ({ month, shades: dots.filter((d) => d.month === month).map((d) => d.shade) })),
  });
};
