import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from "react";
import * as Primitive from "@radix-ui/react-dropdown-menu";
import { cn } from "../../lib/utils";
import { componentDefaults } from "../../config";
import { Icon, type IconName } from "./icon";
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
    className={cn("dropdown-content", className)}
    {...props}
  />
));
// Every action names itself with an icon in front of its label. Deleting
// and other actions that cannot be taken back are red.
export const Item = forwardRef<
  ElementRef<typeof Primitive.Item>,
  ComponentPropsWithoutRef<typeof Primitive.Item> & {
    icon?: IconName;
    danger?: boolean;
  }
>(({ className, icon, danger, children, ...props }, ref) => (
  <Primitive.Item
    ref={ref}
    className={cn(
      "dropdown-item",
      icon && "dropdown-item-icon",
      danger && "dropdown-item-danger",
      className,
    )}
    {...props}
  >
    {icon && <Icon name={icon} size="small" />}
    {children}
  </Primitive.Item>
));
// A choice of one: the chosen item carries a check in the icon slot, so the
// labels line up with action items.
export const RadioGroup = Primitive.RadioGroup;
export const RadioItem = forwardRef<
  ElementRef<typeof Primitive.RadioItem>,
  ComponentPropsWithoutRef<typeof Primitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <Primitive.RadioItem
    ref={ref}
    className={cn("dropdown-item dropdown-item-icon", className)}
    {...props}
  >
    <span className="dropdown-check">
      <Primitive.ItemIndicator>
        <Icon name="check" size="small" />
      </Primitive.ItemIndicator>
    </span>
    {children}
  </Primitive.RadioItem>
));
RadioItem.displayName = "MenuRadioItem";
Content.displayName = "MenuContent";
Item.displayName = "MenuItem";
