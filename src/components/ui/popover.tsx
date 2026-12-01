import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import * as Primitive from "@radix-ui/react-popover";
import { componentDefaults } from "../../config";
import { cn } from "../../lib/utils";

// A panel that opens from a control, styled like menus.
export const Root = Primitive.Root;
export const Trigger = Primitive.Trigger;
export const Portal = Primitive.Portal;
export const Content = forwardRef<
  ElementRef<typeof Primitive.Content>,
  ComponentPropsWithoutRef<typeof Primitive.Content>
>(({ className, sideOffset = componentDefaults.menuOffset, ...props }, ref) => (
  <Primitive.Content
    ref={ref}
    sideOffset={sideOffset}
    collisionPadding={componentDefaults.collisionPadding}
    className={cn("picker-content", className)}
    {...props}
  />
));
Content.displayName = "PopoverContent";
