import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";
import { Tip } from "./tooltip";

const buttonVariants = cva("button", {
  variants: {
    variant: {
      default: "button-primary",
      outline: "button-outline",
      ghost: "button-ghost",
      danger: "button-danger",
      image: "button-image",
    },
    // One height scale: md (40) beside fields, sm (32) for compact rows.
    // Icon buttons are square and carry their name in aria-label and a hint.
    size: {
      default: "",
      sm: "button-sm",
      icon: "button-icon",
      "icon-sm": "button-icon button-sm",
    },
  },
  defaultVariants: { variant: "default", size: "default" },
});
export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  // The hint shown on hover and focus; icon buttons name themselves with it.
  tip?: string;
}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", tip, ...props }, ref) => {
    const button = (
      <button
        ref={ref}
        type={type}
        aria-label={props["aria-label"] ?? tip}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
    return tip ? <Tip label={tip}>{button}</Tip> : button;
  },
);
Button.displayName = "Button";
