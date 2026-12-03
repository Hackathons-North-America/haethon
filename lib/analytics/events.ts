import { captureAnalyticsEvent } from "@/lib/analytics/client";

// Central definition of the custom events we send to PostHog. Keeping the names
// and property shapes here (rather than sprinkling string literals across
// components) makes them easy to audit and keeps naming consistent. Event names
// follow PostHog's snake_case convention.

/* What a click on a catalog card did. */
export type HackathonCardAction =
  /* The stretched link over the card: the organizer's site in a new tab. */
  | "open_website"
  /* The stretched link, for listings with no site: our detail panel. */
  | "open_details"
  /* The footer's "More info" arrow: our detail panel. */
  | "more_info"
  /* Interested / Applied / Attending. */
  | "track_stage"
  | "vote";

/* Every element of the search bar a click can land on. */
export type SearchBarElement =
  | "region_tab"
  | "location_field"
  | "location_mode_tab"
  | "country_option"
  | "country_chip_remove"
  | "distance_option"
  | "precise_location"
  | "date_field"
  | "date_option"
  | "features_field"
  | "feature_option"
  | "sort_field"
  | "sort_option"
  | "more_toggle"
  | "clear"
  | "submit";

/* What started a search. */
export type SearchTrigger = "submit" | "region_tab" | "sort" | "clear" | "retry" | "url";

type AnalyticsEvents = {
  organizer_hackathon_updated: {
    hackathon_id: string;
    hackathon_name: string;
    format: string;
    status: string;
  };
  organizer_checkin_code_generated: {
    hackathon_id: string;
  };
  organizer_attendees_verified: {
    hackathon_id: string;
    verified_count: number;
  };

  hackathon_card_clicked: {
    action: HackathonCardAction;
    hackathon_id: string;
    hackathon_name: string;
    hackathon_slug: string | null;
    /* 1-based position within its section of the grid. */
    position: number;
    section: "upcoming" | "archived";
    source: string | null;
    /* track_stage: the stage clicked. */
    stage?: string;
    /* vote: which arrow. */
    vote?: "up" | "down";
    /* track_stage / vote: the click undid the current choice (clicking the
       active stage untracks; clicking the active arrow clears the vote). */
    removed?: boolean;
  };

  search_bar_clicked: {
    element: SearchBarElement;
    /* The option picked, where the element has one (a region, country,
       distance, date period, feature or sort order). */
    value?: string;
    /* Toggles: whether the click turned the option on, or opened the field. */
    selected?: boolean;
  };
  /* One per search that put a new result set on screen (not infinite-scroll
     pages). Sent when the results land, so result_count is what they saw. */
  search_performed: {
    trigger: SearchTrigger;
    query: string;
    query_length: number;
    countries: string[];
    format: string;
    date_period: string;
    distance_km: string;
    beginner_friendly: boolean;
    travel_reimbursement: boolean;
    high_schoolers_only: boolean;
    sort: string;
    /* Cards on the first page of results. */
    result_count: number;
    has_more: boolean;
  };
  catalog_archive_toggled: {
    open: boolean;
  };

  /* Clicks on the landing page (/) and in the app's top nav and tab bar.
     Declared with analyticsClickAttributes() so server components can send
     them too; see components/providers/analytics-click-listener.tsx. */
  landing_clicked: {
    element: string;
    label?: string;
    href?: string;
  };
  nav_clicked: {
    element: string;
    label?: string;
    href?: string;
  };
};

export type AnalyticsEventName = keyof AnalyticsEvents;
export type AnalyticsEventProperties<Name extends AnalyticsEventName> = AnalyticsEvents[Name];

export function trackEvent<Name extends AnalyticsEventName>(name: Name, properties: AnalyticsEvents[Name]) {
  // Goes through the SDK-free handle so tracking an event never pulls
  // posthog-js into the bundle of the component that tracks it.
  captureAnalyticsEvent(name, properties);
}
