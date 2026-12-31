'use client';
import { useEffect, type RefObject } from 'react';

/**
 * Calls `draw` with how far the element has been scrolled through, 0 to 1: 0 when its top reaches the top
 * of the window, 1 when its bottom reaches the bottom. Meant for a tall track with a sticky child.
 */
export function useProgress(ref: RefObject<HTMLElement | null>, draw: (p: number) => void) {
  useEffect(() => {
    let frame = 0;
    const run = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const { top, height } = el.getBoundingClientRect();
      draw(Math.min(1, Math.max(0, -top / Math.max(1, height - window.innerHeight))));
    };
    const onScroll = () => { frame ||= requestAnimationFrame(run); };
    run();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  });
}
