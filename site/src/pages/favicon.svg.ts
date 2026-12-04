import { iconSvg } from "../lib/og";

export const GET = async () => new Response(await iconSvg(64), { headers: { "Content-Type": "image/svg+xml" } });
