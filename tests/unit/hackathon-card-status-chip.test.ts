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

/* The cover's top-left corner: the status chip, or the menu icon when there
   is no status (which has no text). */
function topLeftChipText() {
  const corner = container.querySelector("[data-card-status]");
  return corner?.firstElementChild?.textContent || null;
}

function cornerButton() {
  return container.querySelector<HTMLButtonElement>("[data-card-status] > button");
}

function stageButton(value: string) {
  return container.querySelector<HTMLButtonElement>(`[data-card-status] [data-card-value="${value}"]:not([data-card-removed])`);
}

function clearButton() {
  return container.querySelector<HTMLButtonElement>("[data-card-status] [data-card-removed]");
}

describe("cover card status menu", () => {
  it("shows the menu icon top-left when the viewer hasn't tracked the hackathon, not the source or Past edition", () => {
    render(CARD);

    expect(topLeftChipText()).toBeNull();
    expect(cornerButton()?.getAttribute("aria-label")).toBe("Track Status Chip Hackathon");
    expect(container.textContent).not.toContain("Luma");
    expect(container.textContent).not.toContain("Past edition");
  });

  it("shows the viewer's status when they have one", () => {
    render({ ...CARD, trackedStatus: "applied" });

    expect(topLeftChipText()).toBe("Applied");
  });

  it("keeps the stages closed until the corner is clicked", () => {
    render(CARD);

    expect(stageButton("interested")).toBeNull();
    act(() => cornerButton()!.click());
    expect(cornerButton()!.getAttribute("aria-expanded")).toBe("true");
    expect(["interested", "applied", "attending"].map((value) => stageButton(value)?.textContent)).toEqual([
      "Interested",
      "Applied",
      "Attending",
    ]);
    // Nothing to clear yet.
    expect(clearButton()).toBeNull();
  });

  it("sets the status from the menu, switches it from the chip, and clears it", () => {
    render(CARD);

    act(() => cornerButton()!.click());
    act(() => stageButton("interested")!.click());
    expect(topLeftChipText()).toBe("Interested");
    expect(stageButton("applied")).toBeNull();

    act(() => cornerButton()!.click());
    expect(stageButton("interested")!.getAttribute("aria-pressed")).toBe("true");
    act(() => stageButton("attending")!.click());
    expect(topLeftChipText()).toBe("Attending");

    act(() => cornerButton()!.click());
    act(() => clearButton()!.click());
    expect(topLeftChipText()).toBeNull();
    expect(stageButton("interested")).toBeNull();
  });

  it("closes on Escape and on a click outside the menu", () => {
    render(CARD);

    act(() => cornerButton()!.click());
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(stageButton("interested")).toBeNull();

    act(() => cornerButton()!.click());
    act(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(stageButton("interested")).toBeNull();
  });

  it("shows Attended and Won top-left as a chip that doesn't open", () => {
    render({ ...CARD, trackedStatus: "won" });

    expect(topLeftChipText()).toBe("Won");
    expect(cornerButton()).toBeNull();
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

describe("cover card Website overlay", () => {
  it("labels the cover Website when the card opens the organizer's site", () => {
    render({ ...CARD, websiteUrl: "https://example.com" });

    const link = container.querySelector('a[data-card-action="open_website"]:not([aria-hidden])');
    expect(link?.textContent).toBe("Website");
  });

  it("shows no overlay when the card opens our detail page instead", () => {
    render(CARD);

    expect(container.textContent).not.toContain("Website");
  });

  it("has no More info link", () => {
    render({ ...CARD, websiteUrl: "https://example.com" });

    expect(container.textContent).not.toContain("More info");
  });
});

describe("cover card status menu links", () => {
  const LINKED: HackathonCardData = {
    ...CARD,
    discordUrl: "https://discord.com/channels/1/2",
    websiteUrl: "https://example.com",
  };

  function menuText() {
    return Array.from(container.querySelectorAll<HTMLElement>("[data-card-status] [role=group] > *")).map(
      (element) => element.textContent || (element.getAttribute("aria-hidden") === "true" ? "---" : "")
    );
  }

  it("puts Clear with the stages, then a divider, Add to Calendar and Chat on Discord", () => {
    render({ ...LINKED, trackedStatus: "applied" });
    act(() => cornerButton()!.click());

    expect(menuText()).toEqual(["Interested", "Applied", "Attending", "Clear", "---", "Add to Calendar", "Chat on Discord"]);
    expect(container.querySelector<HTMLAnchorElement>('[data-card-action="open_discord"]')?.href).toBe(
      "https://discord.com/channels/1/2"
    );
  });

  it("swaps Add to Calendar for Google Calendar and Outlook, and starts over when reopened", () => {
    render(LINKED);
    act(() => cornerButton()!.click());
    const addToCalendar = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Add to Calendar")!;
    act(() => addToCalendar.click());

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('[data-card-action="add_to_calendar"]'));
    expect(links.map((link) => link.textContent)).toEqual(["Google Calendar", "Outlook"]);
    expect(links[0].href).toContain("calendar.google.com");
    expect(links[0].target).toBe("_blank");

    act(() => cornerButton()!.click());
    act(() => cornerButton()!.click());
    expect(menuText()).toContain("Add to Calendar");
  });

  it("hides what has nowhere to go, and the divider with both gone", () => {
    render({ ...LINKED, discordUrl: null });
    act(() => cornerButton()!.click());
    expect(menuText()).toEqual(["Interested", "Applied", "Attending", "---", "Add to Calendar"]);
    act(() => cornerButton()!.click());

    render({ ...CARD, discordUrl: null, startsAt: null });
    act(() => cornerButton()!.click());
    expect(menuText()).toEqual(["Interested", "Applied", "Attending"]);
  });
});
