export function clientEntry(html) {
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    if (!/\btype\s*=\s*["']module["']/i.test(tag)) continue;
    const source = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (source?.startsWith("/assets/") && source.endsWith(".js")) return source;
  }
  return null;
}

export function clientStyles(html) {
  return (html.match(/<link\b[^>]*>/gi) ?? [])
    .filter((tag) => /\brel\s*=\s*["']stylesheet["']/i.test(tag))
    .map((tag) => tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1])
    .filter(
      (source) => source?.startsWith("/assets/") && source.endsWith(".css"),
    )
    .sort();
}
