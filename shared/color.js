// Groups extracted site colours into the names people say out loud, so a
// colour filter shows every "blue" site rather than one exact hex. A colour
// with a hue of its own comes pale, plain or dark: how much white or black is
// mixed in. Brown stands for dark orange and dark yellow, as people say it.
export const colorFamilies = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "brown",
  "black",
  "gray",
  "white",
];
const hued = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
];
const withoutDark = ["orange", "yellow"];

// Every step in the order of the spectrum, pale to dark within a family.
/** @type {string[]} */
export const colorShades = colorFamilies.flatMap((family) =>
  hued.includes(family)
    ? [
        `pale-${family}`,
        family,
        ...(withoutDark.includes(family) ? [] : [`dark-${family}`]),
      ]
    : [family],
);

// A typical shade per step, shown beside its name.
/** @type {Record<string, string>} */
export const shadeSwatch = {
  "pale-red": "#f4a3a0",
  red: "#e5342b",
  "dark-red": "#7a1712",
  "pale-orange": "#f8c99a",
  orange: "#f28a1b",
  "pale-yellow": "#f8ec9c",
  yellow: "#f5d020",
  "pale-green": "#a9e2b5",
  green: "#2fa84f",
  "dark-green": "#14532d",
  "pale-blue": "#a9c6f5",
  blue: "#2f6fe0",
  "dark-blue": "#12285e",
  "pale-purple": "#ccb2f0",
  purple: "#8a4fd8",
  "dark-purple": "#3b1a66",
  "pale-pink": "#f7bddb",
  pink: "#ec6fb0",
  "dark-pink": "#7a1f4f",
  brown: "#8a5a32",
  black: "#111111",
  gray: "#8c8c8c",
  white: "#f7f7f7",
};

/** @type {Map<string, string | null>} */
const cache = new Map();

/** @param {string} hex @returns {string | null} */
export function colorShade(hex) {
  const key = hex.toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? null;
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(key);
  /** @type {string | null} */
  let shade = null;
  if (match) {
    const [r, g, b] = match.slice(1).map((h) => parseInt(h, 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    const light = (max + min) / 2;
    if (chroma < 0.12)
      shade = light < 0.2 ? "black" : light > 0.85 ? "white" : "gray";
    else {
      const hue =
        max === r
          ? (60 * ((g - b) / chroma) + 360) % 360
          : max === g
            ? 60 * ((b - r) / chroma) + 120
            : 60 * ((r - g) / chroma) + 240;
      const family =
        hue < 15 || hue >= 345
          ? "red"
          : hue < 45
            ? "orange"
            : hue < 70
              ? "yellow"
              : hue < 170
                ? "green"
                : hue < 250
                  ? "blue"
                  : hue < 295
                    ? "purple"
                    : "pink";
      if (
        (family === "orange" && light < 0.35) ||
        (family === "yellow" && light < 0.3)
      )
        shade = "brown";
      else if (light > 0.72) shade = `pale-${family}`;
      else if (light < 0.3) shade = `dark-${family}`;
      else shade = family;
    }
  }
  cache.set(key, shade);
  return shade;
}

// OKLab, where a straight distance follows how different two colours look.
/** @param {string} hex */
function oklab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787055 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// Below this OKLab distance two swatches read as the same colour.
export const sameColorDistance = 0.06;

// The colours a site shows on its card: its backgrounds and accents, not the
// colour of its text, and only one of any colours that look alike.
/**
 * @template {{ hex: string, role?: string }} T
 * @param {T[]} colors
 * @returns {T[]}
 */
export function visibleColors(colors) {
  /** @type {{ color: T, lab: number[] }[]} */
  const shown = [];
  for (const color of colors) {
    if (!/^#[0-9a-f]{6}$/i.test(color.hex) || color.role === "text") continue;
    const lab = oklab(color.hex.toLowerCase());
    if (
      shown.some(
        (other) =>
          Math.hypot(...lab.map((v, i) => v - other.lab[i])) <
          sameColorDistance,
      )
    )
      continue;
    shown.push({ color, lab });
  }
  return shown.map((entry) => entry.color);
}
