import type { APIRoute } from "astro";
import { shortDate, videos, type Video } from "../../../lib/data";
import { ogCard } from "../../../lib/og";

export const getStaticPaths = () => videos.map((v) => ({ params: { id: v.id }, props: { video: v } }));

export const GET: APIRoute = ({ props }) => {
  const { video } = props as { video: Video };
  return ogCard({ kicker: `${shortDate(video.date)} · ${Math.round(video.duration / 60)} min`, title: video.title, body: video.digest?.tldr });
};
