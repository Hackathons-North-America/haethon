CREATE TABLE "hackathon_series_watches" (
	"series_id" uuid PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"changed_at" timestamp with time zone,
	"submission_id" uuid,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hackathon_series_watches" ADD CONSTRAINT "hackathon_series_watches_series_id_hackathon_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."hackathon_series"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_series_watches" ADD CONSTRAINT "hackathon_series_watches_submission_id_hackathon_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."hackathon_submissions"("id") ON DELETE set null ON UPDATE no action;