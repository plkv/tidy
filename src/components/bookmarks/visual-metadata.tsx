import { Tag } from "../ui/tag";
import { canonicalFontNames } from "../../../shared/font-names.js";
import { copy } from "../../content";
import { colorShade, visibleColors } from "../../../shared/color.js";
import type { Bookmark } from "../../types";
import { cn } from "../../lib/utils";
export function FontTags({
  fonts,
  onFont,
  className,
}: {
  fonts: string[];
  onFont?: (font: string) => void;
  className?: string;
}) {
  return (
    <>
      {canonicalFontNames(fonts).map((font) =>
        onFont ? (
          <Tag key={font} className={className} onClick={() => onFont(font)}>
            {font}
          </Tag>
        ) : (
          <span className={cn("tag", className)} key={font}>
            {font}
          </span>
        ),
      )}
    </>
  );
}
export function ColorSwatch({ hex }: { hex: string }) {
  return (
    <span className="color-swatch" aria-hidden="true">
      <svg viewBox="0 0 1 1">
        <rect width="1" height="1" fill={hex} />
      </svg>
    </span>
  );
}
export function VisualMetadata({
  bookmark,
  detailed = false,
  onFont,
  onColor,
}: {
  bookmark: Bookmark;
  detailed?: boolean;
  onFont?: (font: string) => void;
  onColor?: (hex: string) => void;
}) {
  const fonts = canonicalFontNames(bookmark.fonts ?? []);
  const colors = visibleColors(bookmark.colors ?? []);
  if (!colors.length && (!detailed || !fonts.length)) return null;
  return (
    <div
      className={
        detailed
          ? "visual-metadata visual-metadata-detailed"
          : "visual-metadata"
      }
    >
      {detailed && !!fonts.length && (
        <div className="font-tags" aria-label={copy.fonts}>
          <FontTags fonts={fonts} onFont={onFont} />
        </div>
      )}
      {!!colors.length && (
        <div className="color-palette" aria-label={copy.colors}>
          {detailed && <span className="metadata-label">{copy.colors}</span>}
          {colors.map((color) => {
            const shade = colorShade(color.hex);
            return onColor && shade ? (
              <button
                type="button"
                className="color-filter"
                key={color.hex}
                title={copy.colorName(shade)}
                aria-label={copy.filterByColor(copy.colorName(shade))}
                onClick={() => onColor(shade)}
              >
                <ColorSwatch hex={color.hex} />
              </button>
            ) : (
              <span key={color.hex} title={color.hex} aria-label={color.hex}>
                <ColorSwatch hex={color.hex} />
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
