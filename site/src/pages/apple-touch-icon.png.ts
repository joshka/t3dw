import { iconPng } from "../lib/og";

export const GET = async () => new Response(new Uint8Array(await iconPng(180, false)), { headers: { "Content-Type": "image/png" } });
