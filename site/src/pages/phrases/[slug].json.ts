// A phrase's supercut: the clips /phrases/ plays in order, fetched when someone presses play.
import type { APIRoute } from "astro";
import { clipsOf, phrases, play, shortDate, videoById, type Phrase } from "../../lib/data";

export const getStaticPaths = () => phrases.phrases.map((p) => ({ params: { slug: p.slug }, props: { p } }));

export const GET: APIRoute<{ p: Phrase }> = ({ props }) =>
  new Response(JSON.stringify(clipsOf(props.p).map(({ id, t, from, to }) => {
    const v = videoById.get(id)!;
    return { id, from, to, href: play(id, Math.max(0, t - 2)), title: v.title, date: shortDate(v.date) };
  })), { headers: { "content-type": "application/json" } });
