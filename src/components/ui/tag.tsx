import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "./icon";
export function Tag({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cn("tag", className)} {...props} />;
}

export function FilterChip({
  children,
  className,
  removable = true,
  leading,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  removable?: boolean;
  leading?: ReactNode;
}) {
  return (
    <Tag
      className={cn(
        "filter-chip",
        !removable && "filter-chip-clear",
        className,
      )}
      {...props}
    >
      {leading}
      <span>{children}</span>
      {removable && <Icon name="close" size="small" />}
    </Tag>
  );
}
