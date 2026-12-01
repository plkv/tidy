// A tag or an industry can carry an icon: one of the Lucide icons below or an
// emoji. Without one it shows the base tag icon.
export const baseTagIcon = "tag";

// The set offered in the icon picker, in the order shown. Each name is a
// Lucide icon; scripts/build-icons.mjs puts them in the sprites.
export const tagIconSet = [
  "tag",
  "palette",
  "pen-tool",
  "brush",
  "type",
  "layout-grid",
  "layers",
  "code",
  "terminal",
  "cpu",
  "bot",
  "sparkles",
  "smartphone",
  "monitor",
  "music",
  "headphones",
  "clapperboard",
  "camera",
  "image",
  "book-open",
  "newspaper",
  "feather",
  "megaphone",
  "mail",
  "shopping-bag",
  "wallet",
  "coins",
  "gem",
  "briefcase",
  "building-2",
  "users",
  "heart",
  "star",
  "flame",
  "zap",
  "rocket",
  "trophy",
  "globe",
  "plane",
  "house",
  "utensils",
  "coffee",
  "shirt",
  "dumbbell",
  "leaf",
  "heart-pulse",
  "graduation-cap",
  "gamepad-2",
];

// Emoji offered next to the set; any other emoji can be typed or pasted.
export const tagEmojiSet = [
  "🔥",
  "⭐",
  "❤️",
  "✨",
  "🎨",
  "🎵",
  "📷",
  "🎬",
  "📚",
  "💻",
  "🤖",
  "🛍️",
  "💰",
  "✈️",
  "🌿",
  "🚀",
];

const emoji = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Component}|\u200d|\ufe0f|\u20e3)+$/u;

// The first emoji of what was typed or pasted, or "" when there is none.
export function firstEmoji(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment } of segments.segment(text))
    if (emoji.test(segment) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(segment))
      return segment;
  return "";
}

// An icon is a name from the set or a single emoji.
export function isTagIcon(value) {
  if (typeof value !== "string" || !value || value.length > 32) return false;
  return tagIconSet.includes(value) || firstEmoji(value) === value;
}

export const isEmojiIcon = (value) => Boolean(value) && !tagIconSet.includes(value);
