"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, Search, UserRound } from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { HackathonCard } from "@/components/hackathon-card";
import type { HackathonCardData } from "@/components/hackathon-card";
import { NavUnderline } from "@/components/nav-underline";
import { usePrefersReducedMotion } from "@/components/use-prefers-reduced-motion";
import { WatercolorBackdrop } from "@/components/watercolor-backdrop";
import type { LandingDemoData } from "@/components/landing/catalog-demo-data";
import { analyticsClickAttributes } from "@/lib/analytics/click-attributes";
import { regionPresets } from "@/lib/hackathons/region-presets";

/* The demo draws /hackathons at a desktop size and scales the whole page down
   to fit its window, so it reads as a screenshot of the real thing at any
   width. 1440px is the narrowest viewport where the catalog shows three
   columns; the height gives the window a 16:10 laptop screen. */
const PAGE_WIDTH = 1440;
const PAGE_HEIGHT = 900;

/* Timings for the scripted cursor, in ms. A move's length grows with the
   distance it covers, between these bounds; a scroll always takes SCROLL_MS. */
const MOVE_MIN_MS = 1000;
const MOVE_MAX_MS = 1900;
const SCROLL_MS = 1800;
const PRESS_MS = 140;

/* Where the cursor waits between runs, in page pixels. */
const CURSOR_REST = { x: PAGE_WIDTH * 0.62, y: PAGE_HEIGHT * 0.58 };

type Point = { x: number; y: number };

/* Runs `onFrame` once per animation frame with the eased progress (0 to 1)
   until `duration` has passed. Motion is driven from here rather than with CSS
   transitions: app/layout.tsx gives every element a color-only transition
   (`[&_*]:transition-[color,...]`), which overrides a transition-transform
   class and made each move jump straight to its end. Writing the transform per
   frame also lets the cursor follow a curve instead of a straight line. */
function tween(duration: number, onFrame: (progress: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min((now - start) / duration, 1);

      onFrame(easeInOutCubic(t));

      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        resolve();
      }
    });

    signal.addEventListener(
      "abort",
      () => {
        cancelAnimationFrame(frame);
        reject(signal.reason);
      },
      { once: true }
    );
  });
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/* A hand-like path from `from` to `to`: a cubic Bézier whose two control
   points sit off to one side of the straight line, so the cursor travels in a
   gentle arc. `bend` is how far off the line it swings, as a share of the
   distance (negative bends the other way). */
function cursorPath(from: Point, to: Point, bend: number) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  // The unit normal to the line, scaled to the swing.
  const nx = (-dy / distance) * distance * bend;
  const ny = (dx / distance) * distance * bend;
  const c1 = { x: from.x + dx * 0.3 + nx, y: from.y + dy * 0.3 + ny };
  const c2 = { x: from.x + dx * 0.75 + nx * 0.55, y: from.y + dy * 0.75 + ny * 0.55 };

  return (t: number): Point => {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;

    return {
      x: a * from.x + b * c1.x + c * c2.x + d * to.x,
      y: a * from.y + b * c1.y + c * c2.y + d * to.y,
    };
  };
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);

    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true }
    );
  });
}

/* The macOS-style arrow pointer. Its tip is at (5, 3) in the 24-unit box. */
const CURSOR_SIZE = 34;
const CURSOR_TIP = { x: (5 / 24) * CURSOR_SIZE, y: (3 / 24) * CURSOR_SIZE };

function CursorArrow() {
  return (
    <svg className="drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]" height={CURSOR_SIZE} viewBox="0 0 24 24" width={CURSOR_SIZE}>
      <path d="M5 3 19 11.4 12.8 12.9 9.6 19.2Z" fill="#141210" stroke="#fff" strokeLinejoin="round" strokeWidth="1.4" />
    </svg>
  );
}

/* A still copy of the top of /hackathons: the app header with its region
   tabs, and the search bar. Mirrors app-top-nav.tsx and hackathon-search.tsx
   at desktop width; it only has to look right, so it is plain markup rather
   than those components, which need the app's routing and search state. */
function DemoHeader({ activeRegionId, regionCountry }: { activeRegionId: string | null; regionCountry: string | null }) {
  const field = "flex min-h-16 min-w-0 flex-col justify-center px-7 py-2";
  const fieldLabel = "block text-xs font-semibold leading-4 text-ink";
  const fieldValue = "mt-0.5 block truncate text-sm leading-5 text-ink/55";
  const divider = <span className="h-8 w-px shrink-0 bg-ink/10" />;

  return (
    <div className="relative isolate [--dome:30px]">
      <WatercolorBackdrop dome className="absolute inset-x-0 top-0 -z-10 h-[calc(100%+var(--dome))]" />

      <div className="grid min-h-[68px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-12 pt-4">
        <span className="flex min-h-16 items-center justify-self-start">
          <BrandLogo />
        </span>

        <div className="flex items-stretch justify-center gap-10">
          {regionPresets.map((preset) => {
            const active = preset.id === activeRegionId;

            return (
              <span
                className={`relative inline-flex min-h-[68px] items-center px-[5px] py-[7.5px] text-[15px] font-semibold transition-colors ${
                  active ? "text-pine" : "text-ink/55"
                }`}
                data-demo-region={preset.id}
                key={preset.id}
              >
                <span className="relative">
                  {preset.label}
                  <NavUnderline active={active} />
                </span>
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-2 justify-self-end">
          <span className="inline-flex min-h-11 items-center px-4 text-[15px] font-semibold text-ink">Add a hackathon</span>
          <span className="grid size-11 place-items-center rounded-full bg-ink/[0.06] text-ink">
            <UserRound className="size-5" />
          </span>
          <span className="grid size-11 place-items-center rounded-full bg-ink/[0.06] text-ink">
            <Menu className="size-[18px]" strokeWidth={2.2} />
          </span>
        </div>
      </div>

      <div className="px-12 pb-[3.375rem] pt-4">
        <div className="relative mx-auto flex w-[56rem] items-start">
          <div className="flex flex-1 items-center rounded-full border border-ink/12 bg-surface shadow-[0_6px_20px_-6px_rgba(29,42,68,0.18)]">
            <span className={`${field} flex-[1.25]`}>
              <span className={fieldLabel}>Location</span>
              {regionCountry ? (
                <span className="mt-0.5 flex">
                  <span className="inline-flex items-center rounded-full border border-ink/10 bg-surface px-2 py-0.5 text-xs font-semibold text-ink">
                    {regionCountry}
                  </span>
                </span>
              ) : (
                <span className={fieldValue}>Country or near me</span>
              )}
            </span>
            {divider}
            <span className={`${field} flex-1`}>
              <span className={fieldLabel}>Date</span>
              <span className={fieldValue}>Any date</span>
            </span>
            {divider}
            <span className={`${field} flex-[1.5]`}>
              <span className={fieldLabel}>Features</span>
              <span className={fieldValue}>Add features</span>
            </span>
            {divider}
            <span className={`${field} flex-1`}>
              <span className={fieldLabel}>Sort</span>
              <span className={fieldValue}>Date</span>
            </span>
            <span className="py-1 pl-1 pr-2">
              <span className="grid size-12 place-items-center rounded-full bg-pine text-paper shadow-[0_10px_24px_-10px_rgba(54,37,25,0.65)]">
                <Search className="size-5" />
              </span>
            </span>
          </div>
          <span className="absolute left-full top-0 ml-2 flex h-[calc(4rem+2px)] min-w-[4.5rem] items-center justify-center text-sm font-semibold text-ink/55">
            More
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * The landing page's "see it working" window: a scaled-down copy of
 * /hackathons with hand-picked catalog cards (catalog-demo-data.ts), and a scripted cursor that clicks a
 * region tab (the grid swaps to that region's events) and then upvotes one.
 *
 * It is a picture, not a control: hidden from assistive tech, inert, and
 * covered by a single link to /hackathons. The script only runs while the
 * window is on screen and restarts from the top when it comes back; with
 * reduced motion it shows a still frame of the unfiltered catalog.
 */
export function CatalogDemo({ data }: { data: LandingDemoData }) {
  const windowRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  const scrollRef = useRef(0);
  const cursorRef = useRef<Point>(CURSOR_REST);
  const cursorElementRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  const [scale, setScale] = useState<number | null>(null);
  const [inView, setInView] = useState(false);
  const [regionOn, setRegionOn] = useState(false);
  const [voted, setVoted] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [clicks, setClicks] = useState<(Point & { id: number })[]>([]);

  /* Fit the page to the window's width. Measured before paint so the first
     visible frame is already the right size. */
  useLayoutEffect(() => {
    const viewport = viewportRef.current;

    if (!viewport) {
      return;
    }

    const observer = new ResizeObserver(() => {
      scaleRef.current = viewport.clientWidth / PAGE_WIDTH;
      setScale(scaleRef.current);
    });

    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = windowRef.current;

    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), {
      threshold: 0.35,
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* The center of an element on the scaled page, in page pixels. Page
     coordinates don't move when the page scrolls; the cursor's do. */
  const locate = useCallback((selector: string): Point | null => {
    const page = pageRef.current;
    const target = page?.querySelector(selector);

    if (!page || !target) {
      return null;
    }

    const pageBox = page.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const scaleNow = scaleRef.current || 1;

    return {
      x: (box.left - pageBox.left + box.width / 2) / scaleNow,
      y: (box.top - pageBox.top + box.height / 2) / scaleNow,
    };
  }, []);

  const measured = scale !== null;
  const playing = measured && inView && !reducedMotion;

  useEffect(() => {
    if (!playing) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const pause = (ms: number) => wait(ms, signal);
    const regionSelector = `[data-demo-region="${data.region.id}"]`;
    const voteSelector = '[data-demo-vote] button[aria-label^="Upvote"]';
    let clickId = 0;

    let bendSide = 1;

    /* Both of these write the transform straight to the element on every
       frame, so the animations never re-render React. */
    function setScroll(y: number) {
      scrollRef.current = y;

      if (pageRef.current) {
        pageRef.current.style.transform = `translateY(${-y}px)`;
      }
    }

    function setCursorPoint(point: Point) {
      cursorRef.current = point;

      if (cursorElementRef.current) {
        cursorElementRef.current.style.transform = `translate(${point.x - CURSOR_TIP.x}px, ${point.y - CURSOR_TIP.y}px)`;
      }
    }

    function scrollTo(y: number) {
      const from = scrollRef.current;

      return tween(SCROLL_MS, (t) => setScroll(from + (y - from) * t), signal);
    }

    /* Glides along an arc to `to` (window pixels), alternating which side the
       arc bows to and how far, so no two moves look alike. */
    async function glideTo(to: Point) {
      const from = cursorRef.current;
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      const duration = Math.min(MOVE_MAX_MS, Math.max(MOVE_MIN_MS, 700 + distance * 1.2));

      bendSide = -bendSide;
      const path = cursorPath(from, to, bendSide * (0.1 + Math.random() * 0.12));

      await tween(duration, (t) => setCursorPoint(path(t)), signal);
      await pause(180);
    }

    async function moveTo(selector: string) {
      const point = locate(selector);

      if (point) {
        await glideTo({ x: point.x, y: point.y - scrollRef.current });
      }
    }

    async function click(effect: () => void) {
      const point = cursorRef.current;

      clickId += 1;
      setClicks((list) => [...list.slice(-2), { ...point, id: clickId }]);
      setPressed(true);
      await pause(PRESS_MS);
      effect();
      setPressed(false);
    }

    async function run() {
      /* A fresh start (first play, or back on screen) jumps to the top with
         the cursor at rest; later loops glide back to rest instead. */
      setScroll(0);
      setCursorPoint(CURSOR_REST);

      for (;;) {
        /* Old rings would replay their animation when the window comes back
           on screen and they mount again, so each run starts without any. */
        setClicks([]);
        setRegionOn(false);
        setVoted(false);
        await glideTo(CURSOR_REST);
        await pause(1100);

        // Pick the region tab: the grid swaps to that region's events.
        await moveTo(regionSelector);
        await click(() => setRegionOn(true));
        await pause(1500);

        // Scroll until the first card's footer sits in the lower part of the
        // window, then upvote it.
        const vote = locate(voteSelector);
        const pageHeight = pageRef.current?.offsetHeight ?? PAGE_HEIGHT;

        if (vote) {
          await scrollTo(Math.round(Math.min(Math.max(vote.y - PAGE_HEIGHT * 0.66, 0), pageHeight - PAGE_HEIGHT)));
        }

        await pause(350);
        await moveTo(voteSelector);
        await click(() => setVoted(true));
        await pause(2200);

        // Back to the top and clear the tab, as a second click does on the
        // real page.
        await scrollTo(0);
        await pause(300);
        await moveTo(regionSelector);
        await click(() => setRegionOn(false));
        await pause(1800);
      }
    }

    run().catch(() => {
      // Aborted: the window left the screen or the page unmounted.
    });

    return () => controller.abort();
  }, [data.region.id, locate, playing]);

  const region = regionPresets.find((preset) => preset.id === data.region.id);
  const regionCountry = region?.filters.countries.length === 1 ? region.filters.countries[0]! : null;
  const cards: HackathonCardData[] = (regionOn ? data.region.cards : data.cards).map((card, index) =>
    regionOn && voted && index === 0 ? { ...card, upvotes: (card.upvotes ?? 0) + 1, viewerVote: 1 } : card
  );

  return (
    <div className="relative min-w-0" ref={windowRef}>
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-xl border border-ink/15 bg-paper shadow-[0_32px_64px_-32px_rgba(27,25,23,0.5)]"
        inert
      >
        {/* Window chrome. */}
        <div className="relative flex h-8 items-center gap-1.5 border-b border-ink/10 bg-surface px-3 sm:h-9">
          <span className="size-2.5 rounded-full bg-ink/15" />
          <span className="size-2.5 rounded-full bg-ink/15" />
          <span className="size-2.5 rounded-full bg-ink/15" />
          <span className="absolute inset-x-16 truncate text-center text-[12px] font-medium text-ink/55">
            Hackathons North America
          </span>
        </div>

        <div className="relative overflow-hidden" ref={viewportRef} style={{ aspectRatio: `${PAGE_WIDTH} / ${PAGE_HEIGHT}` }}>
          <div
            className={`absolute left-0 top-0 origin-top-left transition-opacity duration-300 ${measured ? "opacity-100" : "opacity-0"}`}
            style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${scale ?? 0})` }}
          >
            {/* Scrolled by the script, which sets its transform directly. */}
            <div className="bg-paper text-ink" ref={pageRef}>
              <DemoHeader activeRegionId={regionOn ? data.region.id : null} regionCountry={regionOn ? regionCountry : null} />

              <div className="px-12 pb-20 pt-30">
                <div className="px-8">
                  <p className="mb-7 font-serif text-[23.4px] font-semibold tracking-[-0.02em] text-ink">
                    Upcoming hackathons
                  </p>
                  {/* Preview cards dim their disabled vote arrows; the real
                      catalog's are full strength, so undo that here. Keyed by
                      the tab so a switch replays the cards' entrance. */}
                  <div
                    className="grid grid-cols-3 gap-x-8 gap-y-14 [&_button:disabled]:opacity-100"
                    key={regionOn ? "region" : "all"}
                  >
                    {cards.map((card, index) => (
                      <div
                        className="flex animate-demo-card-in motion-reduce:animate-none"
                        data-demo-vote={index === 0 ? "" : undefined}
                        key={card.id}
                        style={{ animationDelay: `${index * 70}ms` }}
                      >
                        <HackathonCard hackathon={card} preview showSource />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {playing ? (
              <>
                {clicks.map((ring) => (
                  <span
                    className="pointer-events-none absolute size-12 animate-demo-click rounded-full border-2 border-ember bg-ember/20"
                    key={ring.id}
                    style={{ left: ring.x - 24, top: ring.y - 24 }}
                  />
                ))}
                {/* Positioned by the script, which sets its transform directly.
                    The style only places it at rest when it mounts: it never
                    changes, so React never writes it again over the script's. */}
                <span
                  className="pointer-events-none absolute left-0 top-0"
                  ref={cursorElementRef}
                  style={{ transform: `translate(${CURSOR_REST.x - CURSOR_TIP.x}px, ${CURSOR_REST.y - CURSOR_TIP.y}px)` }}
                >
                  {/* Inline, so the layout's color-only transition rule can't
                      override it. */}
                  <span
                    className="block origin-[15%_10%]"
                    style={{ transform: pressed ? "scale(0.82)" : "scale(1)", transition: "transform 90ms ease-out" }}
                  >
                    <CursorArrow />
                  </span>
                </span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <Link
        {...analyticsClickAttributes("landing_clicked", {
          element: "catalog_demo",
          label: "Browse hackathons",
          href: "/hackathons",
        })}
        aria-label="Browse hackathons"
        className="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pine"
        href="/hackathons"
      />
    </div>
  );
}
