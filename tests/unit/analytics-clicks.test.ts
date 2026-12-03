import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HackathonCard, type HackathonCardData } from "@/components/hackathon-card";
import { AnalyticsClickListener } from "@/components/providers/analytics-click-listener";
import { analyticsClickAttributes, readAnalyticsClick } from "@/lib/analytics/click-attributes";
import { registerAnalyticsClient, resetAnalyticsClientForTests } from "@/lib/analytics/client";

vi.mock("next/navigation", () => ({
  usePathname: () => "/hackathons",
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const CARD: HackathonCardData = {
  date: "Sep 1 - 2, 2099",
  downvotes: 0,
  endsAt: "2099-09-02T00:00:00.000Z",
  id: "h1",
  location: "Toronto",
  name: "Click Test Hackathon",
  slug: "click-test",
  source: { label: "MLH", type: "mlh" },
  startsAt: "2099-09-01T00:00:00.000Z",
  upvotes: 3,
  viewerVote: null,
  websiteUrl: "https://example.com",
};

let root: Root | null = null;
let container: HTMLDivElement;
let capture: ReturnType<typeof vi.fn<(event: string, properties?: Record<string, unknown>) => void>>;

/* jsdom can't navigate; stop links from trying once tracking has seen the click. */
function blockNavigation(event: Event) {
  event.preventDefault();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => "{}" })));
  resetAnalyticsClientForTests();
  capture = vi.fn<(event: string, properties?: Record<string, unknown>) => void>();
  registerAnalyticsClient({ capture });
  container = document.createElement("div");
  document.body.append(container);
  document.addEventListener("click", blockNavigation);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  document.removeEventListener("click", blockNavigation);
  vi.unstubAllGlobals();
});

function cardClicks() {
  return capture.mock.calls.filter(([event]) => event === "hackathon_card_clicked").map(([, properties]) => properties);
}

function click(selector: string) {
  const element = container.querySelector<HTMLElement>(selector);

  if (!element) {
    throw new Error(`Nothing matches ${selector}`);
  }

  act(() => element.click());
}

describe("click attributes", () => {
  it("reads the event declared on the clicked element or its nearest marked ancestor", () => {
    container.innerHTML = `<a ${Object.entries(
      analyticsClickAttributes("landing_clicked", { element: "hero_cta", href: "/hackathons" })
    )
      .map(([name, value]) => `${name}='${value}'`)
      .join(" ")}><span id="inner">Browse</span></a><p id="plain">Nothing</p>`;

    expect(readAnalyticsClick(container.querySelector("#inner"))).toEqual({
      event: "landing_clicked",
      properties: { element: "hero_cta", href: "/hackathons" },
    });
    expect(readAnalyticsClick(container.querySelector("#plain"))).toBeNull();
  });

  it("still sends the event when its properties can't be parsed", () => {
    container.innerHTML = `<button data-analytics-event="nav_clicked" data-analytics-props="{oops">Go</button>`;

    expect(readAnalyticsClick(container.querySelector("button"))).toEqual({
      event: "nav_clicked",
      properties: undefined,
    });
  });

  it("sends declared clicks from anywhere in the document", () => {
    act(() =>
      root!.render(
        h(
          "div",
          null,
          h(AnalyticsClickListener),
          h("a", { href: "/sign-in", ...analyticsClickAttributes("nav_clicked", { element: "log_in" }) }, h("b", null, "Log in"))
        )
      )
    );

    click("b");

    expect(capture).toHaveBeenCalledExactlyOnceWith("nav_clicked", { element: "log_in" });
  });
});

describe("HackathonCard click tracking", () => {
  function renderCard(props: Partial<Parameters<typeof HackathonCard>[0]> = {}) {
    act(() =>
      root!.render(
        h(HackathonCard, { analytics: { position: 4, section: "upcoming" }, hackathon: CARD, ...props })
      )
    );
  }

  const base = {
    hackathon_id: "h1",
    hackathon_name: "Click Test Hackathon",
    hackathon_slug: "click-test",
    position: 4,
    section: "upcoming",
    source: "MLH",
  };

  it("reports the card's own link as opening the organizer's site", () => {
    renderCard();
    click('[data-card-action="open_website"]');

    expect(cardClicks()).toEqual([{ ...base, action: "open_website" }]);
  });

  it("reports a stage pick, and clicking it again as removing it", () => {
    renderCard();
    click('[data-card-action="track_stage"][data-card-value="applied"]');
    click('[data-card-action="track_stage"][data-card-value="applied"]');

    expect(cardClicks()).toEqual([
      { ...base, action: "track_stage", stage: "applied", removed: false },
      { ...base, action: "track_stage", stage: "applied", removed: true },
    ]);
  });

  it("reports which vote arrow was clicked", () => {
    renderCard();
    click('[data-card-action="vote"][data-card-value="down"]');

    expect(cardClicks()).toEqual([{ ...base, action: "vote", vote: "down", removed: false }]);
  });

  it("reports More info separately from the card link", () => {
    renderCard();
    click('[data-card-action="more_info"] span');

    expect(cardClicks()).toEqual([{ ...base, action: "more_info" }]);
  });

  it("ignores clicks that land on no control", () => {
    renderCard();
    click("h2");

    expect(cardClicks()).toEqual([]);
  });

  it("sends nothing for cards outside the catalog grid or in preview", () => {
    renderCard({ analytics: undefined });
    click('[data-card-action="open_website"]');

    renderCard({ preview: true });
    click("article");

    expect(cardClicks()).toEqual([]);
  });
});
