import { componentDefaults } from "../../config";
import { Children, forwardRef, isValidElement, type ReactNode } from "react";
import * as Primitive from "@radix-ui/react-select";
import { cn } from "../../lib/utils";
import { Icon } from "./icon";
type Props = {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
  className?: string;
  id?: string;
  "aria-label"?: string;
  disabled?: boolean;
};
export const Select = forwardRef<HTMLButtonElement, Props>(
  (
    { value, onValueChange, children, className, id, disabled, ...props },
    ref,
  ) => (
    <span className={cn("select-wrapper", className)}>
      <Primitive.Root
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
      >
        <Primitive.Trigger
          ref={ref}
          id={id}
          className="select select-trigger"
          {...props}
        >
          <Primitive.Value />
          <Primitive.Icon asChild>
            <Icon name="chevron-down" />
          </Primitive.Icon>
        </Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            className="dropdown-content select-content"
            position="popper"
            align="end"
            sideOffset={componentDefaults.menuOffset}
            collisionPadding={componentDefaults.collisionPadding}
          >
            <Primitive.Viewport>
              {Children.toArray(children).map((child) => {
                if (
                  !isValidElement<{ value: string; children: ReactNode }>(child)
                )
                  return null;
                return (
                  <Primitive.Item
                    className="dropdown-item select-option"
                    key={child.props.value}
                    value={child.props.value}
                  >
                    <Primitive.ItemText>
                      {child.props.children}
                    </Primitive.ItemText>
                    <Primitive.ItemIndicator>
                      <Icon name="check" />
                    </Primitive.ItemIndicator>
                  </Primitive.Item>
                );
              })}
            </Primitive.Viewport>
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </span>
  ),
);
Select.displayName = "Select";
