import ipaddr from "ipaddr.js";
export function previewImageUrl(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.port && !["80", "443"].includes(url.port))
    )
      return null;
    if (ipaddr.isValid(host)) {
      if (ipaddr.process(host).range() !== "unicast") return null;
    } else if (
      !host.includes(".") ||
      /\.(?:localhost|local|internal|test|invalid)$/.test(host)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
