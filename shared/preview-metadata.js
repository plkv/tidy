import { Parser } from "htmlparser2";

export function metadataImages(html, pageUrl) {
  const og = [],
    twitter = [];
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name !== "meta" || !attrs.content) return;
        const property = (attrs.property ?? attrs.name ?? "").toLowerCase();
        const list = /^(og:image|og:image:url|og:image:secure_url)$/.test(
          property,
        )
          ? og
          : /^twitter:image(?::src)?$/.test(property)
            ? twitter
            : null;
        if (!list) return;
        try {
          const url = new URL(attrs.content, pageUrl);
          if (/^https?:$/.test(url.protocol) && !url.username && !url.password)
            list.push(url.href);
        } catch {}
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return [...new Set([...og, ...twitter])];
}
