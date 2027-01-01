'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, ChevronDownIcon } from './icons';
import type { QuestionPriority } from './types';

export const PRIORITY_OPTIONS: readonly {
  value: QuestionPriority;
  label: string;
  description: string;
  pastelBg: string;
  accent: string;
}[] = [
  {
    value: 'high',
    label: 'High',
    description: 'Blocks planning or quote',
    pastelBg: '#FCE4DC',
    accent: '#FA8F65',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Shapes scope or design',
    pastelBg: '#FFF0D9',
    accent: '#F3BC76',
  },
  {
    value: 'low',
    label: 'Low',
    description: 'Non-critical detail',
    pastelBg: '#E2ECE0',
    accent: '#A8C3A8',
  },
];

export const PRIORITY_META: Record<
  QuestionPriority,
  (typeof PRIORITY_OPTIONS)[number]
> = {
  high: PRIORITY_OPTIONS[0]!,
  medium: PRIORITY_OPTIONS[1]!,
  low: PRIORITY_OPTIONS[2]!,
};

/**
 * Bauhaus geometric priority symbol shared across filter pills, closed trigger,
 * and open custom dropdown options so colour is never the sole indicator.
 * - High: Coral diamond (#FA8F65)
 * - Medium: Apricot semicircle (#F3BC76)
 * - Low: Sage circle (#A8C3A8)
 */
export function PriorityShape({
  priority,
  size = 14,
  className,
}: {
  priority: QuestionPriority;
  size?: number;
  className?: string;
}) {
  if (priority === 'high') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-hidden="true"
        className={className}
      >
        <polygon points="8,1 15,8 8,15 1,8" fill="#FA8F65" />
      </svg>
    );
  }
  if (priority === 'medium') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-hidden="true"
        className={className}
      >
        <path d="M1.5 11.75a6.5 6.5 0 0 1 13 0Z" fill="#F3BC76" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={className}
    >
      <circle cx="8" cy="8" r="5.5" fill="#A8C3A8" />
    </svg>
  );
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  placement: 'bottom' | 'top';
}

const POPOVER_WIDTH = 196;
const POPOVER_EST_HEIGHT = 186;
const POPOVER_GAP = 6;
const VIEWPORT_MARGIN = 10;

export function PrioritySelector({
  value,
  onChange,
  open,
  onOpenChange,
  ariaLabel,
  id,
  fullWidth = false,
}: {
  value: QuestionPriority;
  onChange: (next: QuestionPriority) => void;
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  ariaLabel: string;
  id?: string;
  fullWidth?: boolean;
}) {
  const autoId = useId();
  const triggerId = id ?? `br-prio-trigger-${autoId}`;
  const listboxId = `br-prio-listbox-${autoId}`;
  const headingId = `br-prio-heading-${autoId}`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const closeTimerRef = useRef<number | null>(null);

  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<'entering' | 'open' | 'closing'>(
    open ? 'open' : 'entering'
  );
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      PRIORITY_OPTIONS.findIndex((o) => o.value === value)
    )
  );
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const computeCoords = useCallback((): PopoverCoords | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = fullWidth ? Math.max(POPOVER_WIDTH, rect.width) : POPOVER_WIDTH;

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const placement: 'bottom' | 'top' =
      spaceBelow < POPOVER_EST_HEIGHT && spaceAbove > spaceBelow
        ? 'top'
        : 'bottom';

    const top =
      placement === 'bottom'
        ? Math.min(vh - POPOVER_EST_HEIGHT - VIEWPORT_MARGIN, rect.bottom + POPOVER_GAP)
        : Math.max(VIEWPORT_MARGIN, rect.top - POPOVER_EST_HEIGHT - POPOVER_GAP);

    const maxLeft = Math.max(VIEWPORT_MARGIN, vw - menuWidth - VIEWPORT_MARGIN);
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft));

    return { top, left, width: menuWidth, placement };
  }, [fullWidth]);

  // Mount & animate open / animate close & unmount cleanly (async callbacks only)
  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (open) {
      const idx = Math.max(
        0,
        PRIORITY_OPTIONS.findIndex((o) => o.value === value)
      );
      let innerRaf = 0;
      const outerRaf = window.requestAnimationFrame(() => {
        setActiveIndex(idx);
        setCoords(computeCoords());
        setMounted(true);
        setPhase('entering');
        innerRaf = window.requestAnimationFrame(() => {
          setPhase('open');
          optionRefs.current[idx]?.focus({ preventScroll: true });
        });
      });
      return () => {
        window.cancelAnimationFrame(outerRaf);
        if (innerRaf) window.cancelAnimationFrame(innerRaf);
      };
    }

    if (mounted) {
      const closeRaf = window.requestAnimationFrame(() => {
        setPhase('closing');
      });
      closeTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        closeTimerRef.current = null;
      }, 150);
      return () => window.cancelAnimationFrame(closeRaf);
    }
    return undefined;
  }, [open, mounted, value, computeCoords]);

  // Keep popover anchored accurately on scroll / resize while mounted
  useLayoutEffect(() => {
    if (!mounted) return;
    const reposition = () => {
      const next = computeCoords();
      if (next) setCoords(next);
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [mounted, computeCoords]);

  // Outside click & Escape dismissal
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        onOpenChange(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onOpenChange]);

  const selectOption = (next: QuestionPriority) => {
    if (next !== value) {
      onChange(next);
    }
    onOpenChange(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) {
        e.preventDefault();
        onOpenChange(true);
      }
    }
  };

  const handleOptionKeyDown = (
    e: ReactKeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (idx + 1) % PRIORITY_OPTIONS.length;
      setActiveIndex(nextIdx);
      optionRefs.current[nextIdx]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx =
        (idx - 1 + PRIORITY_OPTIONS.length) % PRIORITY_OPTIONS.length;
      setActiveIndex(nextIdx);
      optionRefs.current[nextIdx]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
      optionRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = PRIORITY_OPTIONS.length - 1;
      setActiveIndex(last);
      optionRefs.current[last]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectOption(PRIORITY_OPTIONS[idx]!.value);
    } else if (e.key === 'Tab') {
      onOpenChange(false);
    }
  };

  const current = PRIORITY_META[value];
  const canPortal = typeof document !== 'undefined';

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={mounted ? listboxId : undefined}
        data-priority={value}
        onClick={() => onOpenChange(!open)}
        onKeyDown={handleTriggerKeyDown}
        className={`br-q-prio-trigger ${fullWidth ? 'w-full' : ''}`}
      >
        <span className="inline-flex items-center gap-2">
          <PriorityShape priority={value} size={13} />
          <span>{current.label}</span>
        </span>
        <ChevronDownIcon size={14} className="br-q-prio-chevron shrink-0" />
      </button>

      {mounted &&
        canPortal &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            data-state={phase}
            data-placement={coords.placement}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
            }}
            className="br-q-popover"
          >
            <p id={headingId} className="br-q-popover-heading">
              Set priority
            </p>
            <div
              id={listboxId}
              role="listbox"
              aria-labelledby={headingId}
              className="br-q-popover-list"
            >
              {PRIORITY_OPTIONS.map((opt, idx) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={idx === activeIndex ? 0 : -1}
                    data-priority={opt.value}
                    data-active={idx === activeIndex ? 'true' : undefined}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectOption(opt.value)}
                    onKeyDown={(e) => handleOptionKeyDown(e, idx)}
                    className="br-q-option"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <PriorityShape priority={opt.value} size={14} />
                      <span>{opt.label}</span>
                    </span>
                    {selected && (
                      <CheckIcon
                        size={15}
                        className="shrink-0 text-[#1A1B1F]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
