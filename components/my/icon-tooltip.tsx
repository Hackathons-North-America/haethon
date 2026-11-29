import type { ReactNode } from "react";

/* A small label above an icon button, shown on hover (after a short delay)
   and on keyboard focus. CSS only, so it costs no JS. The label is hidden
   from assistive tech: the wrapped control already carries an aria-label
   with the same meaning, so a screen reader would only hear it twice. */
export function IconTooltip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 translate-y-0.5 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-paper opacity-0 shadow-sm transition-[opacity,translate] duration-150 group-hover/tip:translate-y-0 group-hover/tip:opacity-100 group-hover/tip:delay-300 group-has-[:focus-visible]/tip:translate-y-0 group-has-[:focus-visible]/tip:opacity-100 motion-reduce:transition-none"
      >
        {label}
      </span>
    </span>
  );
}
