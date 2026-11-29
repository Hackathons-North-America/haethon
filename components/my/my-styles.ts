// Class names shared by the My Hackathons lists on /account/<username>.

export const myFocusRingClassName =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";

const buttonBase = `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${myFocusRingClassName}`;

/** Small buttons inside the rows' inline forms. */
export const mySmallPrimaryButtonClassName = `${buttonBase} min-h-8 bg-pine px-3 text-xs text-paper hover:bg-pine/90`;
export const mySmallSecondaryButtonClassName = `${buttonBase} min-h-8 border border-ink/15 bg-surface px-3 text-xs text-ink hover:border-ink/25 hover:bg-ink/[0.04]`;
export const mySmallGhostButtonClassName = `${buttonBase} min-h-8 px-2.5 text-xs text-ink/55 hover:text-ink`;

/** A 32px icon button; give it an aria-label and a title. */
export const myIconButtonClassName = `grid size-8 shrink-0 place-items-center rounded-full text-ink/40 transition-colors hover:text-ink ${myFocusRingClassName}`;

/** Quiet text link with an arrow, used in place of outlined buttons. */
export const myTextLinkClassName = `inline-flex items-center gap-1 rounded-sm text-sm font-medium text-ink/55 transition-colors hover:text-ink ${myFocusRingClassName}`;

/* Row actions that stay out of the way: hidden until the row is hovered or
   focused on devices with a mouse, always shown on touch screens. */
export const myRevealOnHoverClassName =
  "transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100";

export const myInputClassName =
  "h-8 min-w-0 rounded-lg border border-ink/15 bg-surface px-3 text-sm text-ink outline-none placeholder:text-ink/40 focus:border-pine";

/* Same as the profile's section headings: these lists sit under them on
   /account/<username>. */
export const mySectionTitleClassName = "text-lg font-semibold tracking-tight text-ink sm:text-xl";

export const myGroupLabelClassName = "text-xs font-semibold uppercase tracking-[0.14em] text-ink/50";

/** A list of rows separated by hairlines, with no surrounding box. */
export const myListPanelClassName = "divide-y divide-ink/10 border-y border-ink/10";
