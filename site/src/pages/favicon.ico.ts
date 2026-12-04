import { iconPng, pngToIco } from "../lib/og";

export const GET = async () => new Response(new Uint8Array(pngToIco(await iconPng(32), 32)), { headers: { "Content-Type": "image/x-icon" } });
