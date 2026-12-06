import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date as pgDate,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const geographyPoint = customType<{ data: { lat: number; lng: number }; driverData: string }>({
  dataType() {
    return "geography";
  },
  toDriver(value) {
    return `SRID=4326;POINT(${value.lng} ${value.lat})`;
  },
});

export const roleEnum = pgEnum("role", ["user", "admin", "organizer", "sponsor"]);
export const hackathonFormatEnum = pgEnum("hackathon_format", ["online", "in_person"]);
export const hackathonStatusEnum = pgEnum("hackathon_status", ["draft", "upcoming", "live", "completed", "archived"]);
export const applicationStatusEnum = pgEnum("application_status", ["interested", "applied", "attending", "attended", "won"]);
export const importStatusEnum = pgEnum("import_status", ["pending", "approved", "rejected", "merged"]);
export const sourceTypeEnum = pgEnum("source_type", [
  "devpost",
  "mlh",
  "luma",
  "cerebral_valley",
  "hackclub",
  "organizer_site",
  "manual",
  "other",
]);
export const leadStatusEnum = pgEnum("lead_status", ["new", "contacted", "qualified", "closed"]);
export const attendanceSourceEnum = pgEnum("attendance_source", [
  "inferred",
  "manual",
  "system_verified",
  "organizer_verified",
  "admin_verified",
]);
export const organizationMembershipRoleEnum = pgEnum("organization_membership_role", ["owner", "admin", "editor"]);
export const organizationMembershipStatusEnum = pgEnum("organization_membership_status", ["pending", "approved", "rejected"]);
export const submissionStatusEnum = pgEnum("submission_status", ["pending", "approved", "rejected", "merged", "withdrawn"]);
export const submitterTypeEnum = pgEnum("submitter_type", ["organizer", "community"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id").notNull().unique(),
    email: text("email").notNull().unique(),
    // Permanent public-profile handle. It is assigned when the local user is
    // created and deliberately left unchanged by later Clerk profile syncs.
    username: varchar("username", { length: 48 }).notNull().unique(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    imageUrl: text("image_url"),
    role: roleEnum("role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("users_role_idx").on(table.role)]
);

export const userProfiles = pgTable("user_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" })
    .unique(),
  headline: varchar("headline", { length: 160 }),
  bio: text("bio"),
  locationCity: varchar("location_city", { length: 120 }),
  locationRegion: varchar("location_region", { length: 120 }),
  countryCode: varchar("country_code", { length: 2 }),
  school: varchar("school", { length: 160 }),
  githubUrl: text("github_url"),
  linkedinUrl: text("linkedin_url"),
  instagramUrl: text("instagram_url"),
  xUrl: text("x_url"),
  devpostUrl: text("devpost_url"),
  /* Devpost profile-ownership proof. The user places the one-time code in
     their Devpost bio; once we see it there, the handle it was checked
     against is recorded with a timestamp. Imports require the verified
     handle to still match devpostUrl, so relinking someone else's profile
     silently invalidates the verification. */
  devpostVerificationCode: varchar("devpost_verification_code", { length: 32 }),
  devpostVerifiedHandle: varchar("devpost_verified_handle", { length: 60 }),
  devpostVerifiedAt: timestamp("devpost_verified_at", { withTimezone: true }),
  devpostImportedAt: timestamp("devpost_imported_at", { withTimezone: true }),
  portfolioUrl: text("portfolio_url"),
  skills: jsonb("skills").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 160 }).notNull().unique(),
  websiteUrl: text("website_url"),
  logoUrl: text("logo_url"),
  description: text("description"),
  isVerified: boolean("is_verified").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hackathonSeries = pgTable(
  "hackathon_series",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    websiteUrl: text("website_url"),
    /* Marks a series (e.g. Hack the North) as returning annually. Past
       editions of recurring series stay in the public catalog until the next
       edition is published. */
    isRecurring: boolean("is_recurring").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("hackathon_series_slug_idx").on(table.slug)]
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: organizationMembershipRoleEnum("role").notNull().default("editor"),
    status: organizationMembershipStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.userId] }),
    index("organization_memberships_user_idx").on(table.userId),
    index("organization_memberships_status_idx").on(table.status),
  ]
);

export const hackathons = pgTable(
  "hackathons",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    seriesId: uuid("series_id").references(() => hackathonSeries.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    name: varchar("name", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 200 }).notNull().unique(),
    shortDescription: text("short_description"),
    websiteUrl: text("website_url"),
    imageUrl: text("image_url"),
    /* Resized square WebP copies of imageUrl (600x600 and 1200x1200) hosted on
       UploadThing, made in the background whenever the image is set or
       changed (lib/hackathons/cover-thumbnails.ts). Both are set together or
       both null; null means "show the original". Cleared in the same write
       that changes imageUrl, so they never describe a different image. */
    imageThumbSmallUrl: text("image_thumb_small_url"),
    imageThumbLargeUrl: text("image_thumb_large_url"),
    applicationUrl: text("application_url"),
    venue: varchar("venue", { length: 160 }),
    format: hackathonFormatEnum("format").notNull().default("in_person"),
    status: hackathonStatusEnum("status").notNull().default("draft"),
    beginnerFriendly: boolean("beginner_friendly").notNull().default(false),
    travelReimbursement: boolean("travel_reimbursement").notNull().default(false),
    highSchoolersOnly: boolean("high_schoolers_only").notNull().default(false),
    prizeAmountUsd: integer("prize_amount_usd"),
    /* Discord username of one organizer hackers can ping. Required on the
       organizer submission form; null for scraped/community listings. */
    discordTag: varchar("discord_tag", { length: 32 }),
    /* An admin's answer to "should this hackathon get a Discord channel?":
       "approved" or "denied". Null means nobody has decided yet, and no
       channel is made or reused for it until someone does (see
       lib/discord/channel-decisions.ts). Being published says nothing about
       the channel: auto-approved scraper events are published without asking,
       but their channel still waits for an admin. */
    discordChannelDecision: varchar("discord_channel_decision", { length: 16 }),
    /* "HNA approved" (Hackathons North America): an admin marked this
       hackathon as worth keeping in full. Hackathons without it lose their
       cover image 30 days after they end (lib/hackathons/cover-retention.ts);
       every other field is kept either way. Admin-only, never shown publicly.
       hnaApprovedAt is when it was first approved, null while unapproved. */
    hnaApproved: boolean("hna_approved").notNull().default(false),
    hnaApprovedAt: timestamp("hna_approved_at", { withTimezone: true }),
    /* Where the listing came from, compiled once when the hackathon is
       created (derived from the import's source URL) and admin-editable
       afterwards. Later sightings of the same event never overwrite it.
       Null renders no source badge. */
    source: sourceTypeEnum("source"),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    dataConfidenceScore: numeric("data_confidence_score", { precision: 5, scale: 2 }).default("0"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("hackathons_series_idx").on(table.seriesId),
    index("hackathons_status_idx").on(table.status),
    index("hackathons_format_idx").on(table.format),
    index("hackathons_name_trgm_idx").using("gin", sql`${table.name} gin_trgm_ops`),
    uniqueIndex("hackathons_name_slug_idx").on(table.name, table.slug),
    check(
      "hackathons_discord_channel_decision_check",
      sql`${table.discordChannelDecision} is null or ${table.discordChannelDecision} in ('approved', 'denied')`
    ),
  ]
);

/* Feed identities (scraper externalIds such as "luma:evt-…" or "devpost:123")
   of a published hackathon. A re-import carrying any of them updates that
   hackathon instead of going through name/date duplicate matching.
   lastPayload is the feed's payload as last imported under the id: fields
   the feed has changed since then are applied, fields it has not changed
   keep whatever an admin may have edited. */
export const hackathonExternalIds = pgTable(
  "hackathon_external_ids",
  {
    externalId: varchar("external_id", { length: 200 }).primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    lastPayload: jsonb("last_payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("hackathon_external_ids_hackathon_idx").on(table.hackathonId)]
);

export const hackathonLocations = pgTable(
  "hackathon_locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    city: varchar("city", { length: 120 }),
    region: varchar("region", { length: 120 }),
    country: varchar("country", { length: 120 }).notNull(),
    countryCode: varchar("country_code", { length: 2 }),
    latitude: numeric("latitude", { precision: 9, scale: 6 }),
    longitude: numeric("longitude", { precision: 9, scale: 6 }),
    coordinates: geographyPoint("coordinates"),
  },
  (table) => [
    index("hackathon_locations_hackathon_idx").on(table.hackathonId),
    uniqueIndex("hackathon_locations_hackathon_unique_idx").on(table.hackathonId),
    index("hackathon_locations_country_idx").on(table.country),
    index("hackathon_locations_coordinates_idx").using("gist", table.coordinates),
  ]
);

/* World cities seeded from the free GeoNames cities5000 dump (population >
   5000). City autocomplete and coordinate lookups run against this table so
   no external geocoding API is ever called. Refreshed by scripts/db/seed-cities.mjs. */
export const cities = pgTable(
  "cities",
  {
    /* GeoNames' stable numeric id, so re-seeding upserts instead of duplicating. */
    id: integer("id").primaryKey(),
    name: varchar("name", { length: 200 }).notNull(),
    /* Accent-stripped name so "Montreal" still matches "Montréal". */
    asciiName: varchar("ascii_name", { length: 200 }).notNull(),
    region: varchar("region", { length: 120 }),
    country: varchar("country", { length: 120 }).notNull(),
    countryCode: varchar("country_code", { length: 2 }).notNull(),
    latitude: numeric("latitude", { precision: 9, scale: 6 }).notNull(),
    longitude: numeric("longitude", { precision: 9, scale: 6 }).notNull(),
    /* Ranks autocomplete results — "San" should surface San Francisco first. */
    population: integer("population").notNull().default(0),
  },
  (table) => [
    index("cities_name_trgm_idx").using("gin", sql`${table.name} gin_trgm_ops`),
    index("cities_ascii_name_trgm_idx").using("gin", sql`${table.asciiName} gin_trgm_ops`),
    index("cities_country_code_idx").on(table.countryCode),
    /* Exact, case-insensitive city match for imports that arrive without
       coordinates (resolveCityCoordinates). The trigram indexes above only
       serve the ILIKE autocomplete. */
    index("cities_lower_name_idx").on(sql`lower(${table.name})`),
    index("cities_lower_ascii_name_idx").on(sql`lower(${table.asciiName})`),
  ]
);

export const hackathonDates = pgTable(
  "hackathon_dates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    applicationOpensAt: timestamp("application_opens_at", { withTimezone: true }),
    applicationClosesAt: timestamp("application_closes_at", { withTimezone: true }),
    acceptanceAt: timestamp("acceptance_at", { withTimezone: true }),
  },
  (table) => [
    index("hackathon_dates_hackathon_idx").on(table.hackathonId),
    uniqueIndex("hackathon_dates_hackathon_unique_idx").on(table.hackathonId),
    index("hackathon_dates_start_idx").on(table.startsAt),
  ]
);

export const tags = pgTable("tags", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 80 }).notNull().unique(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hackathonTags = pgTable(
  "hackathon_tags",
  {
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.hackathonId, table.tagId] })]
);

export const userHackathons = pgTable(
  "user_hackathons",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    applicationStatus: applicationStatusEnum("application_status").notNull().default("interested"),
    isSaved: boolean("is_saved").notNull().default(true),
    isPinned: boolean("is_pinned").notNull().default(false),
    awardName: varchar("award_name", { length: 180 }),
    devpostUrl: text("devpost_url"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_hackathons_user_event_idx").on(table.userId, table.hackathonId),
    index("user_hackathons_event_status_user_idx").on(table.hackathonId, table.applicationStatus, table.userId),
  ]
);

/* One up (+1) or down (-1) vote per user per hackathon edition. Clearing a vote
   deletes the row. Totals are not aggregated on read: a trigger on this table
   maintains hackathon_vote_totals on every insert, update and delete (cascades
   included), and reads take the totals from there. */
export const hackathonVotes = pgTable(
  "hackathon_votes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    value: smallint("value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.hackathonId] }),
    index("hackathon_votes_hackathon_value_idx").on(table.hackathonId, table.value),
    check("hackathon_votes_value_check", sql`${table.value} in (-1, 1)`),
  ]
);

/* Up and down vote totals per hackathon, written only by the
   hackathon_votes_sync_totals trigger on hackathon_votes (plain SQL in the
   migration: Drizzle cannot declare triggers) and never by application code.
   A hackathon nobody has voted on has no row here, which reads as 0 / 0.

   The totals deliberately do not live on the hackathons row: every vote would
   then rewrite that wide, heavily indexed row. */
export const hackathonVoteTotals = pgTable("hackathon_vote_totals", {
  hackathonId: uuid("hackathon_id")
    .primaryKey()
    .references(() => hackathons.id, { onDelete: "cascade" }),
  upvoteCount: integer("upvote_count").notNull().default(0),
  downvoteCount: integer("downvote_count").notNull().default(0),
});

export const userHackathonAttendanceDays = pgTable(
  "user_hackathon_attendance_days",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    attendedOn: pgDate("attended_on", { mode: "date" }).notNull(),
    source: attendanceSourceEnum("source").notNull().default("inferred"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_hackathon_attendance_unique_idx").on(table.userId, table.hackathonId, table.attendedOn),
    index("user_hackathon_attendance_user_day_idx").on(table.userId, table.attendedOn),
    index("user_hackathon_attendance_event_user_day_idx").on(table.hackathonId, table.userId, table.attendedOn),
  ]
);

export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    key: varchar("key", { length: 240 }).primaryKey(),
    count: integer("count").notNull().default(1),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("rate_limit_buckets_expires_idx").on(table.expiresAt)]
);

export const hackathonCheckinCodes = pgTable(
  "hackathon_checkin_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 20 }).notNull().unique(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("hackathon_checkin_codes_hackathon_idx").on(table.hackathonId)]
);

/* Kept temporarily for compatibility with application instances from before
   migration 0019 during a rolling production deployment. New code reads and
   writes hackathons.source; remove this table in a later cleanup release. */
export const sources = pgTable(
  "sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id").references(() => hackathons.id, { onDelete: "cascade" }),
    sourceType: sourceTypeEnum("source_type").notNull(),
    sourceUrl: text("source_url").notNull(),
    reliabilityScore: numeric("reliability_score", { precision: 5, scale: 2 }).default("0"),
    importedAt: timestamp("imported_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("sources_hackathon_idx").on(table.hackathonId)]
);

export const importBatches = pgTable("import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceName: varchar("source_name", { length: 120 }).notNull(),
  runId: varchar("run_id", { length: 120 }).notNull().unique(),
  rawPayloadUrl: text("raw_payload_url"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const importItems = pgTable(
  "import_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    importBatchId: uuid("import_batch_id")
      .notNull()
      .references(() => importBatches.id, { onDelete: "cascade" }),
    matchedHackathonId: uuid("matched_hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
    externalId: varchar("external_id", { length: 200 }),
    payload: jsonb("payload").notNull(),
    status: importStatusEnum("status").notNull().default("pending"),
    duplicateScore: numeric("duplicate_score", { precision: 5, scale: 2 }).default("0"),
    reviewNotes: text("review_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("import_items_batch_idx").on(table.importBatchId)]
);

export const hackathonSubmissions = pgTable(
  "hackathon_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    submittedByUserId: uuid("submitted_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    submitterType: submitterTypeEnum("submitter_type").notNull(),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    matchedHackathonId: uuid("matched_hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
    approvedHackathonId: uuid("approved_hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
    status: submissionStatusEnum("status").notNull().default("pending"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    normalizedName: varchar("normalized_name", { length: 180 }).notNull(),
    websiteUrl: text("website_url").notNull(),
    sourceUrl: text("source_url").notNull(),
    duplicateScore: numeric("duplicate_score", { precision: 5, scale: 2 }).default("0"),
    reviewerNotes: text("reviewer_notes"),
    rejectionReason: text("rejection_reason"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewClaimedAt: timestamp("review_claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("hackathon_submissions_status_idx").on(table.status),
    index("hackathon_submissions_submitter_idx").on(table.submittedByUserId),
    index("hackathon_submissions_organization_idx").on(table.organizationId),
  ]
);

/* The weekly recurring-hackathon watch (lib/hackathons/recurring-watch.ts):
   for each series marked recurring, the page last read for it and a hash of
   that page's visible text. A new hash after the quiet period queues the
   series' next edition on /admin/import; submissionId is that card, and no
   new card is raised while it waits for a decision. */
export const hackathonSeriesWatches = pgTable("hackathon_series_watches", {
  seriesId: uuid("series_id")
    .primaryKey()
    .references(() => hackathonSeries.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  contentHash: varchar("content_hash", { length: 64 }).notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  /* When the hash last changed after the quiet period (a card was raised). */
  changedAt: timestamp("changed_at", { withTimezone: true }),
  submissionId: uuid("submission_id").references(() => hackathonSubmissions.id, { onDelete: "set null" }),
  /* Why the last read failed; null after a successful read. The hash is kept. */
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const organizerClaims = pgTable(
  "organizer_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    message: text("message"),
    status: importStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("organizer_claims_user_status_hackathon_idx").on(table.userId, table.status, table.hackathonId)]
);

export const sponsorLeads = pgTable("sponsor_leads", {
  id: uuid("id").defaultRandom().primaryKey(),
  companyName: varchar("company_name", { length: 180 }).notNull(),
  contactName: varchar("contact_name", { length: 180 }).notNull(),
  email: text("email").notNull(),
  websiteUrl: text("website_url"),
  message: text("message"),
  budgetUsd: integer("budget_usd"),
  status: leadStatusEnum("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const organizerLeads = pgTable("organizer_leads", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationName: varchar("organization_name", { length: 180 }).notNull(),
  contactName: varchar("contact_name", { length: 180 }).notNull(),
  email: text("email").notNull(),
  eventName: varchar("event_name", { length: 180 }),
  websiteUrl: text("website_url"),
  message: text("message"),
  status: leadStatusEnum("status").notNull().default("new"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hackathonId: uuid("hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
    title: varchar("title", { length: 180 }).notNull(),
    description: text("description"),
    demoUrl: text("demo_url"),
    repoUrl: text("repo_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("projects_user_hackathon_idx").on(table.userId, table.hackathonId)]
);

export const achievements = pgTable(
  "achievements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 180 }).notNull(),
    description: text("description"),
    awarder: varchar("awarder", { length: 180 }),
    awardedAt: timestamp("awarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("achievements_user_idx").on(table.userId)]
);

export const hackathonResults = pgTable(
  "hackathon_results",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placement: varchar("placement", { length: 120 }),
    awardName: varchar("award_name", { length: 180 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("hackathon_results_user_hackathon_idx").on(table.userId, table.hackathonId),
    index("hackathon_results_hackathon_idx").on(table.hackathonId),
  ]
);

export const discordGuilds = pgTable("discord_guilds", {
  id: uuid("id").defaultRandom().primaryKey(),
  guildSnowflake: text("guild_snowflake").notNull().unique(),
  hackathonId: uuid("hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
  name: varchar("name", { length: 180 }).notNull(),
  /* The private channel the bot posts review items to (see
     lib/discord/review-queue.ts). Created by the bot on first use. */
  reviewChannelSnowflake: text("review_channel_snowflake"),
  /* Lease held by the one request currently posting review messages, so two
     drains never create two review channels or post an item twice. */
  reviewLeaseUntil: timestamp("review_lease_until", { withTimezone: true }),
  /* Lease held by the one worker sending reminder DMs (see
     lib/discord/event-reminders.ts), so overlapping runs never double the DM
     rate. Kept for 15 minutes after Discord pushes back, as the cooldown. */
  reminderLeaseUntil: timestamp("reminder_lease_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const discordChannels = pgTable("discord_channels", {
  id: uuid("id").defaultRandom().primaryKey(),
  guildId: uuid("guild_id")
    .notNull()
    .references(() => discordGuilds.id, { onDelete: "cascade" }),
  seriesId: uuid("series_id").references(() => hackathonSeries.id, { onDelete: "set null" }),
  hackathonId: uuid("hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
  channelSnowflake: text("channel_snowflake").notNull().unique(),
  name: varchar("name", { length: 180 }).notNull(),
  /* Admin-chosen channel name. While set, the sync still moves the channel
     between categories and refreshes its topic but never renames it. */
  nameOverride: varchar("name_override", { length: 100 }),
  category: varchar("category", { length: 120 }),
  /* The bot's pinned intro message, and the hackathon it describes. Its
     reminder reactions are read from it (lib/discord/event-reminders.ts).
     Both are set together whenever an intro is posted. */
  introMessageSnowflake: text("intro_message_snowflake"),
  introHackathonId: uuid("intro_hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("discord_channels_guild_series_idx").on(table.guildId, table.seriesId),
  index("discord_channels_hackathon_idx").on(table.hackathonId),
  index("discord_channels_series_idx").on(table.seriesId),
]);

/* One reminder DM sent (or deliberately skipped) for a reaction on a pinned
   intro: kind is "applications" (❤️), "day" (1️⃣) or "week" (2️⃣). The row is
   written before the DM goes out, so no reminder is ever sent twice. "Stop
   reminders for this event" writes all three kinds at once. */
export const discordReminderDeliveries = pgTable(
  "discord_reminder_deliveries",
  {
    discordUserId: text("discord_user_id").notNull(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.discordUserId, table.hackathonId, table.kind] }),
    check("discord_reminder_deliveries_kind_check", sql`${table.kind} in ('applications', 'day', 'week')`),
  ]
);

/* Discord users who pressed "Stop all HNA reminders". The daily check never
   DMs them, whatever they react. */
export const discordReminderOptOuts = pgTable("discord_reminder_opt_outs", {
  discordUserId: text("discord_user_id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/* Discord work an admin action asked for, done after the response is sent
   (see lib/discord/channel-jobs.ts). Jobs run one at a time across the whole
   deployment, so two of them can never create a channel for the same series or
   reorder the same category at once. The partial unique index keeps a
   double-click from queueing a hackathon twice. */
export const discordChannelJobs = pgTable(
  "discord_channel_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    hackathonId: uuid("hackathon_id")
      .notNull()
      .references(() => hackathons.id, { onDelete: "cascade" }),
    /* "ensure": make or reuse the channel of a Canadian or US event, leave
       other events alone. "refresh": the full sync after an import changed an
       existing hackathon. */
    kind: varchar("kind", { length: 16 }).notNull(),
    /* "ensure" only: leave a hackathon that already has a channel untouched. */
    keepExisting: boolean("keep_existing").notNull().default(false),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    /* What the sync returned, once done. */
    result: jsonb("result").$type<Record<string, unknown>>(),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    blocksQueue: boolean("blocks_queue").notNull().default(false),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("discord_channel_jobs_pending_hackathon_idx")
      .on(table.hackathonId)
      .where(sql`${table.status} = 'pending'`),
    index("discord_channel_jobs_status_created_idx").on(table.status, table.createdAt),
    check("discord_channel_jobs_status_check", sql`${table.status} in ('pending', 'running', 'retrying', 'done', 'failed')`),
    check("discord_channel_jobs_kind_check", sql`${table.kind} in ('ensure', 'refresh')`),
  ]
);

/* One thing waiting on the team, posted as a message with action buttons to
   the private review channel (lib/discord/review-queue.ts):

   - "submission": a pending hackathon_submissions row.
   - "channel_decision": a scraper-imported hackathon waiting on whether it
     gets a Discord channel.
   - "import_duplicate": a scraper row flagged as a possible duplicate of
     `hackathonId`. Nothing else stores these, so the row's import payload is
     kept in `payload`.

   `dedupeKey` keeps the scraper's daily re-sends from posting the same thing
   twice, including after it was skipped. */
export const discordReviewItems = pgTable(
  "discord_review_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kind: varchar("kind", { length: 24 }).notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    submissionId: uuid("submission_id").references(() => hackathonSubmissions.id, { onDelete: "set null" }),
    hackathonId: uuid("hackathon_id").references(() => hackathons.id, { onDelete: "set null" }),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    /* What happened, as the resolved message shows it ("Approved", …). */
    outcome: text("outcome"),
    /* "@discord-name" for a click in Discord, "the website" otherwise. */
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    channelSnowflake: text("channel_snowflake"),
    messageSnowflake: text("message_snowflake"),
    /* The posted message is out of date. Informational only: the channel
       shows one card at a time, and every drain deletes decided cards and
       redraws the one on screen whether or not this is set. */
    messageStale: boolean("message_stale").notNull().default(false),
    /* Its place in line: oldest is shown first. "Skip for now" resets it. */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("discord_review_items_kind_dedupe_idx").on(table.kind, table.dedupeKey),
    index("discord_review_items_status_created_idx").on(table.status, table.createdAt),
    index("discord_review_items_submission_idx").on(table.submissionId),
    check("discord_review_items_kind_check", sql`${table.kind} in ('submission', 'channel_decision', 'import_duplicate')`),
    check("discord_review_items_status_check", sql`${table.status} in ('pending', 'resolved')`),
  ]
);

/* An /add-hackathon form in progress. Discord pop-ups hold five fields, so
   the organizer form is filled over several; each step's answers are kept
   here until the last one is submitted. Removed on submit, and by the daily
   Discord sync once a day old. */
export const discordFormDrafts = pgTable(
  "discord_form_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    discordUserId: text("discord_user_id").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("discord_form_drafts_updated_idx").on(table.updatedAt)]
);

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
  userHackathons: many(userHackathons),
  projects: many(projects),
  achievements: many(achievements),
  organizationMemberships: many(organizationMemberships),
  hackathonSubmissions: many(hackathonSubmissions),
  attendanceDays: many(userHackathonAttendanceDays),
}));

export const hackathonsRelations = relations(hackathons, ({ one, many }) => ({
  series: one(hackathonSeries, {
    fields: [hackathons.seriesId],
    references: [hackathonSeries.id],
  }),
  organization: one(organizations, {
    fields: [hackathons.organizationId],
    references: [organizations.id],
  }),
  location: one(hackathonLocations, {
    fields: [hackathons.id],
    references: [hackathonLocations.hackathonId],
  }),
  dates: one(hackathonDates, {
    fields: [hackathons.id],
    references: [hackathonDates.hackathonId],
  }),
  legacySources: many(sources),
  tags: many(hackathonTags),
  attendanceDays: many(userHackathonAttendanceDays),
}));

export const hackathonSeriesRelations = relations(hackathonSeries, ({ many }) => ({
  hackathons: many(hackathons),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  memberships: many(organizationMemberships),
  submissions: many(hackathonSubmissions),
}));

export type InsertUser = typeof users.$inferInsert;
export type SelectHackathonSeries = typeof hackathonSeries.$inferSelect;
export type SelectHackathon = typeof hackathons.$inferSelect;
export type SelectUser = typeof users.$inferSelect;
export type SelectHackathonSubmission = typeof hackathonSubmissions.$inferSelect;
