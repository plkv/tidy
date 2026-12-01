import { useState, type ReactNode } from "react";
import { Icon } from "./icon";
import { SkeletonText } from "./skeleton";
import * as Menu from "./menu";
import { Tip } from "./tooltip";
import { copy } from "../../content";
import { cn } from "../../lib/utils";
export function FilterSection({
  id,
  title,
  count,
  children,
  forceOpen = false,
  defaultOpen = true,
  menu,
}: {
  id: string;
  title: string;
  // null while the library loads: a bar stands in for the number.
  count: number | null;
  children: ReactNode;
  forceOpen?: boolean;
  defaultOpen?: boolean;
  // Items for the whole group; three dots show on the right on hover.
  menu?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [open, setOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(`bookmark-library.section.${id}`);
      return saved === null ? defaultOpen : saved !== "closed";
    } catch {
      return defaultOpen;
    }
  });
  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(
        `bookmark-library.section.${id}`,
        next ? "open" : "closed",
      );
    } catch {}
  }
  return (
    <section className="filter-group">
      <div
        className={cn("group-label section-header", menu && "has-menu")}
        data-menu-open={menuOpen || undefined}
      >
        <button
          className="section-toggle"
          type="button"
          aria-expanded={forceOpen || open}
          aria-controls={`section-${id}`}
          onClick={toggle}
        >
          <span>{title}</span>
          <span className="section-count">
            {count === null ? <SkeletonText length={2} /> : count}
          </span>
          <Icon name="chevron-down" />
        </button>
        {menu && (
          <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Tip label={copy.sectionActions(title)}>
              <Menu.Trigger asChild>
                <button
                  type="button"
                  className="nav-menu-trigger section-menu-trigger"
                  aria-label={copy.sectionActions(title)}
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
      {/* The list stays in the page and folds to nothing, so opening and
          closing can move; a folded list takes no focus. */}
      <div
        id={`section-${id}`}
        className="filter-section-content"
        data-open={forceOpen || open}
        inert={!forceOpen && !open}
      >
        <div className="filter-section-inner">{children}</div>
      </div>
    </section>
  );
}
