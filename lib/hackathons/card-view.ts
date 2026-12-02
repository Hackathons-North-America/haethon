/* The /hackathons grid's Full / Simple switch. Full shows each card's cover
   image; Simple drops the cover band so more cards fit on screen. The choice
   is a per-browser convenience kept in localStorage, so it never reaches the
   server: the static page always renders Full, and the stored choice takes
   over once the page hydrates. */

export type CardView = "full" | "simple";

export const CARD_VIEW_STORAGE_KEY = "hna:card-view";

/* Same-tab writes don't fire `storage`, so the setter announces itself. */
const CARD_VIEW_CHANGE_EVENT = "hna:card-view-change";

/* Storage can be unavailable (private mode, blocked site data). Then the
   choice lives here for the rest of the page's life, and a fresh load starts
   on Full again. */
let unsavedView: CardView = "full";

export function readStoredCardView(): CardView {
  try {
    return window.localStorage.getItem(CARD_VIEW_STORAGE_KEY) === "simple" ? "simple" : "full";
  } catch {
    return unsavedView;
  }
}

export function writeStoredCardView(view: CardView) {
  unsavedView = view;

  try {
    window.localStorage.setItem(CARD_VIEW_STORAGE_KEY, view);
  } catch {
    // Without storage, unsavedView carries the choice until a reload.
  }

  window.dispatchEvent(new CustomEvent<CardView>(CARD_VIEW_CHANGE_EVENT, { detail: view }));
}

/* Fires on this tab's writes and on another tab changing the setting. */
export function subscribeToCardView(onChange: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key === null || event.key === CARD_VIEW_STORAGE_KEY) {
      onChange();
    }
  }

  window.addEventListener("storage", handleStorage);
  window.addEventListener(CARD_VIEW_CHANGE_EVENT, onChange);

  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(CARD_VIEW_CHANGE_EVENT, onChange);
  };
}
