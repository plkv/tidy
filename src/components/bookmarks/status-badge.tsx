import { copy } from "../../content";
import type { Health } from "../../types";
import { cn } from "../../lib/utils";

export function Status({
  health,
  parked = false,
}: {
  health: Health;
  parked?: boolean;
}) {
  if (health !== "dead" && !parked) return null;
  return (
    <span className={cn("health", "health-dead")}>
      <span className="status-dot" />
      {copy.dead}
    </span>
  );
}
