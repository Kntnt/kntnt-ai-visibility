CREATE TABLE "destination" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"sealed_secret" text NOT NULL,
	"first_day" date NOT NULL,
	"gets_answers" boolean NOT NULL,
	"gets_revisions" boolean NOT NULL,
	"switched_on" boolean NOT NULL,
	"next_day" date NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failing_since" timestamp with time zone,
	"latest_error" jsonb,
	"last_delivered_at" timestamp with time zone,
	"changed_at" timestamp with time zone NOT NULL,
	"changed_by" jsonb NOT NULL,
	CONSTRAINT "destination_organisationId_name_unique" UNIQUE("organisation_id","name"),
	CONSTRAINT "destination_attempts" CHECK ("destination"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "destination" ADD CONSTRAINT "destination_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;