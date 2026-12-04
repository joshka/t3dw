import type { APIRoute } from "astro";
import { topicTimeline, topics, type Topic } from "../../../lib/data";
import { ogCard } from "../../../lib/og";

export const getStaticPaths = () => topics.filter((t) => topicTimeline(t.slug).length).map((t) => ({ params: { slug: t.slug }, props: { topic: t } }));

export const GET: APIRoute = ({ props }) => {
  const { topic } = props as { topic: Topic };
  return ogCard({ kicker: `topic · ${topicTimeline(topic.slug).length} moments`, title: topic.title, body: topic.about });
};
