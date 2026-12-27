import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

const starts = 6;
const mostDegrees = 6;

/** Degrees for a speed in pixels per millisecond, never more than a slight lean. */
export const tiltOf = (speed: number) => Math.max(-mostDegrees, Math.min(mostDegrees, speed * 5));

type Drag = { x: number; y: number; lastX: number; lastTime: number; isMoving: boolean; target: Element | null; release: () => void };

/**
 * U09. Drags one thing by its handle onto an element with `data-drop`. It leans with its speed, and settles when it is let go.
 * It is an extra: whatever it does must also be in a menu. Only the handle starts it, so scrolling a page never does.
 */
export function useTiltDrag<T extends HTMLElement>(onDrop: (target: string) => void) {
  const thing = useRef<T>(null);
  const drag = useRef<Drag | null>(null);
  useEffect(() => () => drag.current?.release(), []);

  const start = (event: ReactPointerEvent) => {
    const element = thing.current;
    if (!element || event.button !== 0 || drag.current) return;
    event.preventDefault();
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mark = (target: Element | null) => {
      const current = drag.current!;
      if (current.target === target) return;
      current.target?.removeAttribute("data-over");
      target?.setAttribute("data-over", "");
      current.target = target;
    };
    const move = (moved: PointerEvent) => {
      const current = drag.current;
      if (!current || moved.pointerId !== event.pointerId) return;
      const [x, y] = [moved.clientX - current.x, moved.clientY - current.y];
      if (!current.isMoving && Math.hypot(x, y) < starts) return;
      current.isMoving = true;
      const speed = (moved.clientX - current.lastX) / Math.max(1, moved.timeStamp - current.lastTime);
      Object.assign(current, { lastX: moved.clientX, lastTime: moved.timeStamp });
      element.setAttribute("data-dragging", "");
      element.style.transform = `translate(${x}px, ${y}px) rotate(${isStill ? 0 : tiltOf(speed)}deg)`;
      mark(document.elementsFromPoint(moved.clientX, moved.clientY).find((under) => under.matches("[data-drop]") && !element.contains(under)) ?? null);
    };
    const end = () => {
      const target = drag.current?.target?.getAttribute("data-drop");
      drag.current?.release();
      if (target) onDrop(target);
    };
    const cancel = () => drag.current?.release();
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.stopPropagation();
      cancel();
    };
    drag.current = {
      ...{ x: event.clientX, y: event.clientY, lastX: event.clientX, lastTime: event.timeStamp, isMoving: false, target: null },
      release: () => {
        drag.current?.target?.removeAttribute("data-over");
        drag.current = null;
        element.removeAttribute("data-dragging");
        element.style.transform = "";
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("keydown", onKey, true);
      },
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", onKey, true);
  };
  return { thing, handle: { onPointerDown: start } };
}
