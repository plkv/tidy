import {
  forwardRef,
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { cn } from "../../lib/utils";
export const Root = Primitive.Root;
export const Portal = Primitive.Portal;
export const Close = Primitive.Close;
export const Overlay = forwardRef<
  ElementRef<typeof Primitive.Overlay>,
  ComponentPropsWithoutRef<typeof Primitive.Overlay>
>(({ className, ...props }, ref) => (
  <Primitive.Overlay
    ref={ref}
    className={cn("dialog-overlay", className)}
    {...props}
  />
));
export const Content = forwardRef<
  ElementRef<typeof Primitive.Content>,
  ComponentPropsWithoutRef<typeof Primitive.Content>
>(({ className, ...props }, ref) => {
  // A dialog with a picture and a form takes a long first frame to build.
  // Its entrance waits two frames, so the motion plays from the start
  // instead of appearing half done.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  return (
    <Primitive.Content
      ref={ref}
      className={cn("dialog-content", className)}
      data-ready={ready || undefined}
      {...props}
    />
  );
});
export const Title = forwardRef<
  ElementRef<typeof Primitive.Title>,
  ComponentPropsWithoutRef<typeof Primitive.Title>
>(({ className, ...props }, ref) => (
  <Primitive.Title
    ref={ref}
    className={cn("dialog-title", className)}
    {...props}
  />
));
export const Description = Primitive.Description;
Overlay.displayName = "DialogOverlay";
Content.displayName = "DialogContent";
Title.displayName = "DialogTitle";
