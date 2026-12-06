"use client";

import { useSyncExternalStore } from "react";

/* Whether card covers show in black and white or full color. Gray is the
   house look; Color is opt-in from the /hackathons grid's Gray / Color
   switch, and every card surface follows it. The choice is a per-browser
   convenience kept in localStorage, so it never reaches the server: the
   static page always renders Gray, and the stored choice takes over once the
   page hydrates. The tone is a CSS `grayscale` class on the cover, so a
   switch repaints a full grid within a frame and downloads nothing. */

export type CoverTone = "gray" | "color";

export const COVER_TONE_STORAGE_KEY = "hna:cover-tone";

/* Same-tab writes don't fire `storage`, so the setter notifies directly. */
const listeners = new Set<() => void>();

/* Storage can be unavailable (private mode, blocked site data). Then the
   choice lives here for the rest of the page's life, and a fresh load starts
   on Gray again. */
let unsavedTone: CoverTone = "gray";

function readStoredCoverTone(): CoverTone {
  try {
    return window.localStorage.getItem(COVER_TONE_STORAGE_KEY) === "color" ? "color" : "gray";
  } catch {
    return unsavedTone;
  }
}

function getServerCoverTone(): CoverTone {
  return "gray";
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function handleStorage(event: StorageEvent) {
  if (event.key === null || event.key === COVER_TONE_STORAGE_KEY) {
    notify();
  }
}

/* A grid mounts hundreds of cards, so they share one window listener (for
   another tab changing the setting) rather than adding one each. */
function subscribeToCoverTone(onChange: () => void) {
  if (listeners.size === 0) {
    window.addEventListener("storage", handleStorage);
  }
  listeners.add(onChange);

  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function setCoverTone(tone: CoverTone) {
  unsavedTone = tone;

  try {
    window.localStorage.setItem(COVER_TONE_STORAGE_KEY, tone);
  } catch {
    // Without storage, unsavedTone carries the choice until a reload.
  }

  notify();
}

export function useCoverTone(): CoverTone {
  return useSyncExternalStore(subscribeToCoverTone, readStoredCoverTone, getServerCoverTone);
}
