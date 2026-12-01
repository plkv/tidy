import { Button } from "./ui/button";
import { Icon } from "./ui/icon";
import { copy } from "../content";

// Hides and shows the sidebar. It sits in the sidebar's top row while the
// sidebar is open and in front of the page title while it is hidden.
export function SidebarToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  const label = open ? copy.hideSidebar : copy.showSidebar;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="sidebar-toggle"
      tip={label}
      aria-expanded={open}
      onClick={onToggle}
    >
      <Icon name="sidebar" />
    </Button>
  );
}
