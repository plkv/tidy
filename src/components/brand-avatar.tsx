import { useEffect, useRef } from "react";
import { mountAvatar, type MountedAvatar } from "open-bot-avatar/dom";
import type { AvatarDefinition, AvatarState } from "open-bot-avatar";
import { brandAvatar } from "../../shared/brand.js";

// The bookmark itself lives in shared/brand.js, with the icons built from it.
const bookmark = brandAvatar as AvatarDefinition;

export type BrandMood = { state: AvatarState; happy?: boolean };

// The ink colour of the current theme with the page colour for the eyes, so
// the avatar stays as monochrome as the rest of the interface.
function themeColors() {
  const root = getComputedStyle(document.documentElement);
  return {
    color: root.getPropertyValue("--ink").trim() || "#0d0d0d",
    eyeColor: root.getPropertyValue("--canvas").trim() || "#ffffff",
  };
}

// Tidy's face: it follows the pointer, and shows what the library is doing.
export function BrandAvatar({ state, happy = false }: BrandMood) {
  const host = useRef<HTMLSpanElement>(null);
  const avatar = useRef<MountedAvatar | null>(null);
  useEffect(() => {
    avatar.current = mountAvatar(host.current!, {
      definition: bookmark,
      ...themeColors(),
      followPointer: true,
      label: "",
    });
    // The theme is switched on the root element; the colours follow it.
    const theme = new MutationObserver(() =>
      avatar.current?.update(themeColors()),
    );
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class", "style"],
    });
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => avatar.current?.update(themeColors());
    scheme.addEventListener("change", follow);
    return () => {
      theme.disconnect();
      scheme.removeEventListener("change", follow);
      avatar.current?.destroy();
      avatar.current = null;
    };
  }, []);
  useEffect(() => {
    avatar.current?.update({ state, mood: happy ? "happy" : "neutral" });
  }, [state, happy]);
  return <span ref={host} className="brand-avatar" aria-hidden="true" />;
}
