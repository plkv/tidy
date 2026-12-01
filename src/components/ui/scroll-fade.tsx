import { useRef, useState, useLayoutEffect, type ReactNode } from "react";
export function ScrollFade({
  children,
  hidden = false,
}: {
  children: ReactNode;
  hidden?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({
    top: false,
    bottom: false,
    left: false,
    right: false,
  });
  function measure() {
    const e = scroller.current;
    if (!e) return;
    const next = {
      top: e.scrollTop > 1,
      bottom: e.scrollTop + e.clientHeight < e.scrollHeight - 1,
      left: e.scrollLeft > 1,
      right: e.scrollLeft + e.clientWidth < e.scrollWidth - 1,
    };
    setEdges((old) =>
      Object.keys(next).every(
        (key) =>
          old[key as keyof typeof old] === next[key as keyof typeof next],
      )
        ? old
        : next,
    );
  }
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (scroller.current) observer.observe(scroller.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [hidden]);
  return (
    <div
      className="scroll-fade"
      hidden={hidden}
      data-fade-top={edges.top}
      data-fade-bottom={edges.bottom}
      data-fade-left={edges.left}
      data-fade-right={edges.right}
    >
      <div className="filters-scroll" ref={scroller} onScroll={measure}>
        <div className="scroll-fade-inner" ref={inner}>
          {children}
        </div>
      </div>
    </div>
  );
}
