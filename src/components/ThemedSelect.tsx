import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface ThemedSelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface ThemedSelectProps {
  value: string | number;
  onChange: (value: string) => void;
  options: ReadonlyArray<ThemedSelectOption>;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  size?: 'xs' | 'sm' | 'md';
  surface?: 'card' | 'background';
  tabular?: boolean;
  id?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

export function ThemedSelect({
  value,
  onChange,
  options,
  ariaLabel,
  placeholder = 'Sélectionner…',
  disabled = false,
  className = '',
  menuClassName = '',
  size = 'md',
  surface = 'card',
  tabular = false,
  id,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: '',
    timer: null,
  });

  const listboxId = useId();
  const valueStr = String(value ?? '');

  const selectedIndex = useMemo(
    () => options.findIndex((opt) => String(opt.value) === valueStr),
    [options, valueStr]
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const gap = 6;
    const minNeeded = 180;
    const spaceBelow = viewportH - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUpward = spaceBelow < minNeeded && spaceAbove > spaceBelow;
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, availableHeight));
    const width = Math.max(rect.width, 150);
    const maxLeft = Math.max(8, viewportW - width - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    const top = openUpward ? Math.max(8, rect.top - gap) : rect.bottom + gap;

    setMenuPos({
      top,
      left,
      width: Math.min(width, viewportW - 16),
      maxHeight,
      openUpward,
    });
  }, []);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setActiveIndex(-1);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    updatePosition();
    const initialIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : options.findIndex((o) => !o.disabled);
    setActiveIndex(initialIdx);
    setOpen(true);
  }, [disabled, options, selectedIndex, updatePosition]);

  const handleSelectOption = useCallback(
    (opt: ThemedSelectOption) => {
      if (opt.disabled) return;
      onChange(String(opt.value));
      closeMenu(true);
    },
    [onChange, closeMenu]
  );

  // Sync menu position on viewport scroll/resize while open
  useEffect(() => {
    if (!open) return;
    updatePosition();
    let rafId = 0;
    const handleScrollOrResize = (event: Event) => {
      if (
        event.type === 'scroll' &&
        menuRef.current &&
        event.target instanceof Node &&
        menuRef.current.contains(event.target)
      ) {
        return;
      }
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => updatePosition());
    };
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePosition]);

  // Outside pointer dismissal
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open, closeMenu]);

  // Keep active option visible inside scrollable menu
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = optionRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  useEffect(() => {
    return () => {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer);
      }
    };
  }, []);

  const findNextEnabledIndex = (start: number, step: 1 | -1): number => {
    const len = options.length;
    if (len === 0) return -1;
    let idx = start;
    for (let i = 0; i < len; i++) {
      idx = (idx + step + len) % len;
      if (!options[idx]?.disabled) return idx;
    }
    return -1;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab') {
      closeMenu(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev < 0 ? findNextEnabledIndex(-1, 1) : findNextEnabledIndex(prev, 1)
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev < 0 ? findNextEnabledIndex(0, -1) : findNextEnabledIndex(prev, -1)
      );
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(findNextEnabledIndex(-1, 1));
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(findNextEnabledIndex(0, -1));
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIndex >= 0 && options[activeIndex] && !options[activeIndex].disabled) {
        handleSelectOption(options[activeIndex]);
      } else {
        closeMenu(true);
      }
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const state = typeaheadRef.current;
      state.buffer += e.key.toLowerCase();
      if (state.timer !== null) window.clearTimeout(state.timer);
      state.timer = window.setTimeout(() => {
        state.buffer = '';
        state.timer = null;
      }, 600);

      const matchIdx = options.findIndex(
        (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(state.buffer)
      );
      if (matchIdx >= 0) {
        setActiveIndex(matchIdx);
      }
    }
  };

  const sizeClasses =
    size === 'xs'
      ? 'h-8 rounded-md px-2.5 text-xs'
      : size === 'sm'
        ? 'h-9 rounded-lg px-3 text-xs'
        : 'h-10 rounded-lg px-3 text-sm';

  const surfaceClass = surface === 'background' ? 'bg-background' : 'bg-card';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-2.5 border border-input ${surfaceClass} ${sizeClasses} ${
          tabular ? 'tabular-nums' : ''
        } text-foreground transition-colors hover:border-primary/60 hover:bg-accent/40 focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${
          open ? 'border-primary ring-1 ring-primary/35' : ''
        } ${className}`}
      >
        <span className="min-w-0 truncate text-left">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-150 ${
            open ? 'rotate-180 text-primary' : ''
          }`}
        />
      </button>

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              minWidth: menuPos.width,
              maxWidth: 'min(92vw, 380px)',
              transform: menuPos.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className={`z-[120] overflow-hidden rounded-xl border border-border bg-popover/98 text-popover-foreground shadow-2xl shadow-black/70 backdrop-blur-md ${menuClassName}`}
          >
            <div
              style={{ maxHeight: menuPos.maxHeight }}
              className="overflow-y-auto p-1.5 space-y-0.5"
            >
              {options.map((opt, idx) => {
                const isSelected = String(opt.value) === valueStr;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`${String(opt.value)}-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectOption(opt)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      size === 'md' ? 'text-sm' : 'text-xs'
                    } ${tabular ? 'tabular-nums' : ''} ${
                      opt.disabled
                        ? 'cursor-not-allowed opacity-45'
                        : isSelected
                          ? 'bg-primary/15 font-semibold text-primary'
                          : isActive
                            ? 'bg-accent text-accent-foreground'
                            : 'text-popover-foreground/90 hover:bg-accent hover:text-accent-foreground'
                    }`}
                  >
                    <span className="min-w-0 truncate">{opt.label}</span>
                    {isSelected && <Check className="size-3.5 shrink-0 text-primary" />}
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
