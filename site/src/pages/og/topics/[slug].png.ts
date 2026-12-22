import type { APIRoute } from "astro";
import { arcFor, arcLines, reigns, topicTimeline, topics, type Topic } from "../../../lib/data";
import { crownCard, ogCard } from "../../../lib/og";

export const getStaticPaths = () => topics.filter((t) => topicTimeline(t.slug).length).map((t) => ({ params: { slug: t.slug }, props: { topic: t } }));

export const GET: APIRoute = ({ props }) => {
  const { topic } = props as { topic: Topic };
  const arc = topic.crown && arcFor(topic.slug);
  const reign = arc ? reigns(arcLines(arc.text)) : [];
  const now = reign.at(-1);
  if (topic.crown && now) return crownCard({ crown: topic.crown, reigns: reign });
  return ogCard({ kicker: `topic · ${topicTimeline(topic.slug).length} moments`, title: topic.title, body: topic.about });
};
