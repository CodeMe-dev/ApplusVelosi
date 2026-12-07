import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ScrollableTableWrapperProps {
  children: ReactNode;
  scrollClassName?: string;
  toolbarClassName?: string;
  stepPx?: number;
  watchKey?: unknown;
  ariaLabel?: string;
}

export function ScrollableTableWrapper({
  children,
  scrollClassName = 'overflow-auto max-h-[68vh]',
  toolbarClassName = '',
  stepPx = 460,
  watchKey,
  ariaLabel = 'Horizontal table scrollbar',
}: ScrollableTableWrapperProps) {
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'top' | 'table' | null>(null);

  const [tableScrollWidth, setTableScrollWidth] = useState<number>(0);
  const [scrollState, setScrollState] = useState<{ canLeft: boolean; canRight: boolean }>({
    canLeft: false,
    canRight: false,
  });

  const updateScrollMetrics = useCallback(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    setTableScrollWidth((prev) => (prev === sw ? prev : sw));
    const maxScroll = Math.max(0, sw - cw);
    const nextCanLeft = el.scrollLeft > 4;
    const nextCanRight = el.scrollLeft < maxScroll - 4;
    setScrollState((prev) =>
      prev.canLeft === nextCanLeft && prev.canRight === nextCanRight
        ? prev
        : { canLeft: nextCanLeft, canRight: nextCanRight }
    );
    const topEl = topScrollRef.current;
    if (topEl && Math.abs(topEl.scrollLeft - el.scrollLeft) > 1 && syncingScrollRef.current !== 'top') {
      topEl.scrollLeft = el.scrollLeft;
    }
  }, []);

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;

    let rafId = 0;
    const scheduleUpdate = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => updateScrollMetrics());
    };

    updateScrollMetrics();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => scheduleUpdate())
        : null;
    if (ro) {
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            if (ro && el.firstElementChild) {
              ro.observe(el.firstElementChild);
            }
            scheduleUpdate();
          })
        : null;
    mo?.observe(el, { childList: true, subtree: true });

    window.addEventListener('resize', scheduleUpdate);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [updateScrollMetrics, watchKey]);

  function handleTableScroll() {
    const tableEl = tableScrollRef.current;
    const topEl = topScrollRef.current;
    if (!tableEl) return;
    updateScrollMetrics();
    if (syncingScrollRef.current === 'top') {
      syncingScrollRef.current = null;
      return;
    }
    if (topEl && Math.abs(topEl.scrollLeft - tableEl.scrollLeft) > 1) {
      syncingScrollRef.current = 'table';
      topEl.scrollLeft = tableEl.scrollLeft;
    }
  }

  function handleTopBarScroll() {
    const tableEl = tableScrollRef.current;
    const topEl = topScrollRef.current;
    if (!topEl || !tableEl) return;
    if (syncingScrollRef.current === 'table') {
      syncingScrollRef.current = null;
      return;
    }
    if (Math.abs(tableEl.scrollLeft - topEl.scrollLeft) > 1) {
      syncingScrollRef.current = 'top';
      tableEl.scrollLeft = topEl.scrollLeft;
      updateScrollMetrics();
    }
  }

  function scrollTableHorizontally(delta: number) {
    const el = tableScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  }

  return (
    <>
      <div
        className={`bg-[#F8FAFC] border-b border-[#E3E3E3] px-3 py-2 flex items-center gap-2.5 ${toolbarClassName}`}
      >
        <button
          type="button"
          disabled={!scrollState.canLeft}
          onClick={() => scrollTableHorizontally(-stepPx)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E2E8F0] bg-white text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer disabled:cursor-default shrink-0"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Scroll Left
        </button>

        <div
          ref={topScrollRef}
          onScroll={handleTopBarScroll}
          aria-label={ariaLabel}
          className="flex-1 overflow-x-auto overflow-y-hidden h-3.5 rounded-full bg-[#E2E8F0]/60"
        >
          <div style={{ width: Math.max(tableScrollWidth, 1), height: 1 }} />
        </div>

        <button
          type="button"
          disabled={!scrollState.canRight}
          onClick={() => scrollTableHorizontally(stepPx)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#E2E8F0] bg-white text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer disabled:cursor-default shrink-0"
        >
          Scroll Right
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div ref={tableScrollRef} onScroll={handleTableScroll} className={scrollClassName}>
        {children}
      </div>
    </>
  );
}
