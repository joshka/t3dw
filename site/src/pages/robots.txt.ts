// Crawlers may always fetch pages: with NOINDEX=1 that's how they see each page's noindex tag
// (a Disallow here would hide the tag and still let bare URLs into results). Indexed builds list the sitemap.
export const GET = ({ site }: { site: URL }) => {
  const lines = ["User-agent: *", "Allow: /"];
  if (process.env.NOINDEX !== "1") lines.push("", `Sitemap: ${new URL(`${import.meta.env.BASE_URL.replace(/\/?$/, "/")}sitemap-index.xml`, site).href}`);
  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain" } });
};
