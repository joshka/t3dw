// Crawlers may always fetch pages: while NOINDEX is on, that's how they see each page's noindex tag
// (a Disallow here would hide the tag and still let bare URLs into results). NOINDEX=0 adds the sitemap.
export const GET = ({ site }: { site: URL }) => {
  const lines = ["User-agent: *", "Allow: /"];
  if (process.env.NOINDEX === "0") lines.push("", `Sitemap: ${new URL(`${import.meta.env.BASE_URL.replace(/\/?$/, "/")}sitemap-index.xml`, site).href}`);
  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain" } });
};
