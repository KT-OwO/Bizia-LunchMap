import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { RestaurantDetailData } from "./types";

export function DetailHeader({ item }: { item: RestaurantDetailData }) {
  const header = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const [heightPercent, setHeightPercent] = useState(0);

  useLayoutEffect(() => {
    const drawer = header.current?.closest("dialog");
    const shell = drawer?.closest<HTMLElement>(".app-shell");
    if (!drawer || !shell) return;

    const observer = new ResizeObserver(() => {
      setHeightPercent(Math.round(100 * drawer.offsetHeight / window.innerHeight));
    });
    observer.observe(drawer);
    return () => {
      observer.disconnect();
      shell.style.removeProperty("--detail-height");
    };
  }, []);

  function resize(height: number) {
    const shell = header.current?.closest<HTMLElement>(".app-shell");
    shell?.style.setProperty("--detail-height", `${height}px`);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const drawer = event.currentTarget.closest("dialog");
    if (!drawer || !event.isPrimary || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: drawer.offsetHeight };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    resize(start.startHeight + start.startY - event.clientY);
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    const drawer = event.currentTarget.closest("dialog");
    if (!drawer) return;
    switch (event.key) {
      case "ArrowUp": resize(drawer.offsetHeight + 40); break;
      case "ArrowDown": resize(drawer.offsetHeight - 40); break;
      case "Home": resize(0); break;
      case "End": resize(window.innerHeight); break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <div ref={header} className="dialog-hero" role="separator" tabIndex={0}
      aria-label="店舗詳細の高さ" aria-controls="restaurant-detail-content" aria-valuenow={heightPercent}
      aria-valuetext={`画面の${heightPercent}%`} aria-orientation="horizontal"
      onPointerDown={startDrag} onPointerMove={moveDrag} onKeyDown={resizeByKey}
      onLostPointerCapture={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}>
      {item.heroPhotoUrl && (
        <img key={item.heroPhotoUrl} src={item.heroPhotoUrl} alt="" draggable={false}
          onError={(event) => { event.currentTarget.hidden = true; }} />
      )}
      {item.category && <p>ジャンル：{item.category}</p>}
    </div>
  );
}
