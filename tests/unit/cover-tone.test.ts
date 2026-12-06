import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COVER_TONE_STORAGE_KEY, setCoverTone, useCoverTone } from "@/lib/hackathons/cover-tone";

/* Covers are gray unless this browser picked Color, and every mounted card
   follows a change without a reload. */

function ToneProbe({ id }: { id: string }) {
  return h("span", { "data-testid": id }, useCoverTone());
}

let container: HTMLDivElement;
let root: Root;
let entries: Map<string, string>;

function mount(...ids: string[]) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(h("div", null, ...ids.map((id) => h(ToneProbe, { id, key: id })))));
}

function toneOf(id: string) {
  return container.querySelector(`[data-testid="${id}"]`)?.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  /* The test document has no origin, so it has no storage of its own; a Map
     stands in for it. */
  entries = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("cover tone", () => {
  it("starts gray with nothing stored", () => {
    mount("a");
    expect(toneOf("a")).toBe("gray");
  });

  it("reads a stored Color choice", () => {
    entries.set(COVER_TONE_STORAGE_KEY, "color");
    mount("a");
    expect(toneOf("a")).toBe("color");
  });

  it("treats an unknown stored value as gray", () => {
    entries.set(COVER_TONE_STORAGE_KEY, "sepia");
    mount("a");
    expect(toneOf("a")).toBe("gray");
  });

  it("switches every mounted card and saves the choice", () => {
    mount("a", "b");
    act(() => setCoverTone("color"));
    expect([toneOf("a"), toneOf("b")]).toEqual(["color", "color"]);
    expect(entries.get(COVER_TONE_STORAGE_KEY)).toBe("color");

    act(() => setCoverTone("gray"));
    expect([toneOf("a"), toneOf("b")]).toEqual(["gray", "gray"]);
  });

  it("follows another tab changing the setting", () => {
    mount("a");
    entries.set(COVER_TONE_STORAGE_KEY, "color");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: COVER_TONE_STORAGE_KEY }));
    });
    expect(toneOf("a")).toBe("color");
  });

  it("keeps the choice for the page's life when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    mount("a");
    act(() => setCoverTone("color"));
    expect(toneOf("a")).toBe("color");
    act(() => setCoverTone("gray"));
    expect(toneOf("a")).toBe("gray");
  });
});
