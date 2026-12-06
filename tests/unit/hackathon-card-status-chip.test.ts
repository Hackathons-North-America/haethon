import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HackathonCard, type HackathonCardData } from "@/components/hackathon-card";

vi.mock("next/navigation", () => ({
  usePathname: () => "/hackathons",
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const CARD: HackathonCardData = {
  date: "Sep 1 - 2, 2099",
  endsAt: "2099-09-02T00:00:00.000Z",
  id: "h1",
  isPast: true,
  location: "Toronto",
  name: "Status Chip Hackathon",
  slug: "status-chip",
  source: { label: "Luma", type: "luma" },
  startsAt: "2099-09-01T00:00:00.000Z",
};

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "{}" })));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function render(card: HackathonCardData) {
  act(() => root!.render(h(HackathonCard, { hackathon: card })));
}

/* The cover's top-left corner: everything laid over the cover before the
   bottom-left stage stack. */
function topLeftChipText() {
  const chip = container.querySelector(".pointer-events-none.absolute.left-3.top-3");
  return chip?.textContent ?? null;
}

describe("cover card status chip", () => {
  it("shows nothing top-left when the viewer hasn't tracked the hackathon, not the source or Past edition", () => {
    render(CARD);

    expect(topLeftChipText()).toBeNull();
    expect(container.textContent).not.toContain("Luma");
    expect(container.textContent).not.toContain("Past edition");
  });

  it("shows the viewer's status when they have one", () => {
    render({ ...CARD, trackedStatus: "applied" });

    expect(topLeftChipText()).toBe("Applied");
  });

  it("follows a click on the stage stack, and clears when the stage is clicked again", () => {
    render(CARD);
    const interested = () => container.querySelector<HTMLButtonElement>('[data-card-value="interested"]')!;

    act(() => interested().click());
    expect(topLeftChipText()).toBe("Interested");

    act(() => interested().click());
    expect(topLeftChipText()).toBeNull();
  });

  it("shows Attended and Won top-left with no stage stack", () => {
    render({ ...CARD, trackedStatus: "won" });

    expect(topLeftChipText()).toBe("Won");
    expect(container.querySelector('[data-card-action="track_stage"]')).toBeNull();
  });
});

describe("cover card location line", () => {
  it("reads city, region, then the two-letter country code", () => {
    render({ ...CARD, country: "Canada", countryCode: null, location: "Toronto, Ontario" });

    expect(container.querySelector("p[title]")?.textContent).toBe("Toronto, Ontario, CA");
  });

  it("uses the stored code when the card has one", () => {
    render({ ...CARD, country: "United States", countryCode: "US", location: "New York City, New York" });

    expect(container.querySelector("p[title]")?.textContent).toBe("New York City, New York, US");
  });
});
