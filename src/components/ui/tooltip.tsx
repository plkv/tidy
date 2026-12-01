import type { ReactNode } from "react";
import * as Primitive from "@radix-ui/react-tooltip";
import { componentDefaults } from "../../config";

// One delay for every hint in the interface.
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <Primitive.Provider delayDuration={componentDefaults.tooltipDelay}>
      {children}
    </Primitive.Provider>
  );
}

// The name of a control that shows only an icon, on hover and keyboard focus.
export function Tip({
  label,
  children,
  side = "top",
}: {
  label: string;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Primitive.Root>
      <Primitive.Trigger asChild>{children}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          className="tooltip"
          side={side}
          sideOffset={componentDefaults.tooltipOffset}
          collisionPadding={componentDefaults.collisionPadding}
        >
          {label}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
