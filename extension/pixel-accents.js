// Accent colours that a page shows in pictures, video or canvas rather than in
// its styles: a large, strongly coloured area of the screenshot. The photo
// around it (sky, trees, skin) is too muted to count.
//
// pixels: RGB or RGBA bytes of a small copy of the screenshot.
export const pixelAccentSettings = {
  width: 160,
  height: 100,
  // How strong a colour must be: max minus min channel, 0 to 1.
  minChroma: 0.45,
  // Too dark or too light to read as a colour of its own.
  minLight: 0.18,
  maxLight: 0.85,
  // Share of the frame a colour must cover.
  minShare: 0.015,
  limit: 2,
};

const hexOf = (r, g, b) =>
  "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

export function pixelAccents(pixels, channels = 3, settings = pixelAccentSettings) {
  const total = pixels.length / channels;
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += channels) {
    const r = pixels[i] / 255,
      g = pixels[i + 1] / 255,
      b = pixels[i + 2] / 255;
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      chroma = max - min,
      light = (max + min) / 2;
    if (
      chroma < settings.minChroma ||
      light < settings.minLight ||
      light > settings.maxLight
    )
      continue;
    const hue =
      max === r
        ? (60 * ((g - b) / chroma) + 360) % 360
        : max === g
          ? 60 * ((b - r) / chroma) + 120
          : 60 * ((r - g) / chroma) + 240;
    // 15-degree hues in three lightness bands.
    const key = `${Math.floor(hue / 15)}:${Math.min(2, Math.floor((light - settings.minLight) / 0.23))}`;
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0, hue };
    bin.n++;
    bin.r += pixels[i];
    bin.g += pixels[i + 1];
    bin.b += pixels[i + 2];
    bins.set(key, bin);
  }
  const ranked = [...bins.values()].sort((a, b) => b.n - a.n);
  const found = [];
  for (const bin of ranked) {
    if (bin.n / total < settings.minShare || found.length >= settings.limit) break;
    const color = { r: bin.r / bin.n, g: bin.g / bin.n, b: bin.b / bin.n, n: bin.n };
    // A neighbouring bin of the same colour adds to it rather than standing apart.
    const near = found.find(
      (f) => Math.max(Math.abs(f.r - color.r), Math.abs(f.g - color.g), Math.abs(f.b - color.b)) <= 48,
    );
    if (near) continue;
    found.push(color);
  }
  return found.map((c) => ({ hex: hexOf(c.r, c.g, c.b), role: "accent", share: c.n / total }));
}

// Adds pixel accents to the colours read from styles, unless a colour like it
// is there already. Text colours make room first; five colours at most.
export function mergeAccents(colors, accents) {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const close = (a, b) => {
    const x = rgb(a),
      y = rgb(b);
    return x.every((v, i) => Math.abs(v - y[i]) <= 48);
  };
  const merged = [...colors];
  for (const accent of accents) {
    const same = merged.findIndex((c) => close(c.hex, accent.hex));
    if (same !== -1) {
      // Seen as text in the styles and as a large area in the picture: an
      // accent the card shows.
      if (merged[same].role === "text")
        merged[same] = { ...merged[same], role: "accent" };
      continue;
    }
    if (merged.length >= 5) {
      const text = merged.map((c) => c.role).lastIndexOf("text");
      if (text === -1) break;
      merged.splice(text, 1);
    }
    merged.push({ hex: accent.hex, role: "accent" });
  }
  return merged;
}
