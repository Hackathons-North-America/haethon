import type { CSSProperties } from "react";
import { ArrowUpRight, Trophy } from "lucide-react";

import { profileFocusRingClassName } from "@/components/profile/profile-styles";
import { formatDateRange } from "@/lib/hackathons/card-format";
import type { PinnedProfileItem } from "@/lib/profile/profile-page-data";
import { safeExternalUrl } from "@/lib/validations/social";

// Presentational only (no hooks): rendered by the server on both the owner's
// /account/<username> and the public /p/<username>.

/* Reds only, from deep brick to a pale coral, so every card reads as one
   family while no two washes match. */
const WASH_REDS = [
  "185 28 28",
  "220 38 38",
  "239 68 68",
  "244 63 54",
  "225 29 72",
  "248 113 113",
  "252 165 165",
] as const;

/* Fractal noise tile. Blended over the washes it turns the smooth circles
   into a coarse, risograph-like grain. */
const GRAIN_IMAGE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

/* Title fill: light brown at the top of each line down to deep brown. */
const TITLE_GRADIENT = "linear-gradient(180deg, #b08562 0%, #7a5236 45%, #3a2315 100%)";

/* FNV-1a, then mulberry32: a tiny seeded generator, so a hackathon's wash is
   "random" but identical on every render, server and browser alike. */
function seededRandom(seed: string) {
  let hash = 2166136261;

  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  let state = hash >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Four to five soft red circles in random spots. They mostly sit in the lower
 * two thirds so the title on top stays on the cream base; one may peek in at
 * a top corner, fainter, for variety.
 */
function washBackground(seed: string) {
  const random = seededRandom(seed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const red = () => WASH_REDS[Math.floor(random() * WASH_REDS.length)];
  const count = 4 + Math.floor(random() * 2);
  const layers: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const corner = index === 0 && random() < 0.6;
    const x = corner ? (random() < 0.5 ? between(-10, 15) : between(85, 110)) : between(-5, 105);
    const y = corner ? between(-20, 10) : between(45, 115);
    const radius = corner ? between(6, 9) : between(8, 15);
    const alpha = corner ? between(0.35, 0.55) : between(0.6, 0.95);
    const color = red();

    layers.push(
      `radial-gradient(circle ${radius.toFixed(1)}rem at ${x.toFixed(1)}% ${y.toFixed(1)}%, ` +
        `rgb(${color} / ${alpha.toFixed(2)}) 0%, ` +
        `rgb(${color} / ${(alpha * 0.45).toFixed(2)}) 45%, ` +
        `rgb(${color} / 0) 100%)`
    );
  }

  return layers.join(", ");
}

export function PinnedHackathonCard({ item }: { item: PinnedProfileItem }) {
  const devpostUrl = safeExternalUrl(item.devpostUrl);
  const meta = [formatDateRange(item.startsAt, item.endsAt), item.location].filter(Boolean).join(" · ");
  const washStyle: CSSProperties = { backgroundImage: washBackground(item.hackathonId) };
  const titleStyle: CSSProperties = { backgroundImage: TITLE_GRADIENT };

  return (
    // Cream in both themes: the card is a printed keepsake, not chrome.
    <article className="relative isolate flex h-full min-h-[12.75rem] flex-col justify-between overflow-hidden rounded-[28px] bg-[#f6eee4] p-6 ring-1 ring-black/5 sm:min-h-[14.5rem] sm:p-7">
      <div aria-hidden="true" className="absolute inset-0 -z-10" style={washStyle} />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 opacity-70 mix-blend-overlay"
        style={{ backgroundImage: GRAIN_IMAGE }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 opacity-[0.14] mix-blend-multiply"
        style={{ backgroundImage: GRAIN_IMAGE }}
      />

      {/* Two lines at most. The gradient is on an inline span cloned per
          line, so each line runs light to dark; the heading's own color is
          the solid brown the clamp's ellipsis is drawn in. */}
      {/* Title and its date · place stay together at the top; the award and
          Devpost link sit at the bottom. */}
      <div>
        <h3
          className="line-clamp-2 break-words text-[2.75rem] font-semibold leading-[1] tracking-[-0.04em] text-[#3a2315] sm:text-[3rem]"
          title={item.hackathonName}
        >
          <span
            className="bg-clip-text text-transparent [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
            style={titleStyle}
          >
            {item.hackathonName}
          </span>
        </h3>
        {meta ? <p className="mt-3 text-base text-[#3a2315]/75">{meta}</p> : null}
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          {item.isWin ? (
            <p className="inline-flex min-w-0 items-start gap-1.5 text-[15px] font-semibold text-[#4a1d0e]">
              <Trophy aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span className="line-clamp-2">{item.detail}</span>
            </p>
          ) : (
            <span />
          )}
          {devpostUrl ? (
            <a
              className={`-my-3 inline-flex min-h-11 items-center gap-0.5 rounded-sm text-sm font-semibold text-[#3a2315] underline-offset-4 hover:underline ${profileFocusRingClassName}`}
              href={devpostUrl}
              rel="noreferrer nofollow"
              target="_blank"
            >
              Devpost
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
              <span className="sr-only"> project for {item.hackathonName}</span>
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}
