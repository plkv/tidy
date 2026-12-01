import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./icon";
import * as Menu from "./menu";
import { Tip } from "./tooltip";
import { cn } from "../../lib/utils";
import { SkeletonText } from "./skeleton";
import { copy } from "../../content";
type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  count: number | null;
  // The count is still on its way: a bar stands in its place.
  loading?: boolean;
  selected: boolean;
  icon?: IconName;
  // Takes the place of the icon, for a tag's own icon.
  leading?: ReactNode;
  // Menu items; the actions button takes the place of the count on hover.
  menu?: ReactNode;
};
export function NavItem({
  label,
  count,
  loading = false,
  selected,
  icon,
  leading,
  menu,
  className,
  ...props
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={cn(
        "navigation-row",
        selected && "selected",
        menu && "has-menu",
        className,
      )}
      data-menu-open={menuOpen || undefined}
    >
      {leading ?? (icon && <Icon name={icon} />)}
      <button
        type="button"
        className="nav-item"
        title={label}
        aria-pressed={selected}
        {...props}
      >
        <span className="nav-label">{label}</span>
        <span className="nav-count">
          {loading ? <SkeletonText length={4} /> : count}
        </span>
      </button>
      {menu && (
        <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Tip label={copy.rowActions}>
            <Menu.Trigger asChild>
              <button
                type="button"
                className="nav-menu-trigger"
                aria-label={copy.tagActions(label)}
              >
                <Icon name="more" />
              </button>
            </Menu.Trigger>
          </Tip>
          <Menu.Portal>
            <Menu.Content align="end">{menu}</Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
    </div>
  );
}
