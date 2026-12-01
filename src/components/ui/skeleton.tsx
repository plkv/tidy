import { cn } from "../../lib/utils";

// Loading stand-ins built into the real layout. A line of text is a bar as
// tall as Geist's capitals standing on the baseline of the element it
// replaces, so it keeps that element's line box and sits where the letters
// will; its length is counted in characters of that text.
export type SkeletonLength =
  | 2
  | 3
  | 4
  | 6
  | 8
  | 10
  | 12
  | 14
  | 16
  | 18
  | 20
  | 24;

export function SkeletonText({
  length,
  className,
}: {
  length: SkeletonLength;
  className?: string;
}) {
  return (
    <span
      className={cn("skeleton skeleton-text", className)}
      data-length={length}
      aria-hidden="true"
    />
  );
}

// A tag as wide as one with that many characters.
export function SkeletonChip({ length }: { length: SkeletonLength }) {
  return (
    <span className="tag skeleton skeleton-chip" aria-hidden="true">
      <span className="skeleton-space" data-length={length} />
    </span>
  );
}
