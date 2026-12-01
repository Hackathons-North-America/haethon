CREATE TABLE "discord_reminder_deliveries" (
	"discord_user_id" text NOT NULL,
	"hackathon_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discord_reminder_deliveries_discord_user_id_hackathon_id_kind_pk" PRIMARY KEY("discord_user_id","hackathon_id","kind"),
	CONSTRAINT "discord_reminder_deliveries_kind_check" CHECK ("discord_reminder_deliveries"."kind" in ('applications', 'day', 'week'))
);
--> statement-breakpoint
CREATE TABLE "discord_reminder_opt_outs" (
	"discord_user_id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discord_channels" ADD COLUMN "intro_message_snowflake" text;--> statement-breakpoint
ALTER TABLE "discord_channels" ADD COLUMN "intro_hackathon_id" uuid;--> statement-breakpoint
ALTER TABLE "discord_guilds" ADD COLUMN "reminder_lease_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "discord_reminder_deliveries" ADD CONSTRAINT "discord_reminder_deliveries_hackathon_id_hackathons_id_fk" FOREIGN KEY ("hackathon_id") REFERENCES "public"."hackathons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_channels" ADD CONSTRAINT "discord_channels_intro_hackathon_id_hackathons_id_fk" FOREIGN KEY ("intro_hackathon_id") REFERENCES "public"."hackathons"("id") ON DELETE set null ON UPDATE no action;