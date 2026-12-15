CREATE TABLE "day_delivered" (
	"destination_id" uuid NOT NULL,
	"day" date NOT NULL,
	"counts_digest" text NOT NULL,
	"hits_digest" text,
	"rules_version" integer NOT NULL,
	"last_change_record" integer,
	"times_noted" integer NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "day_delivered_destination_id_day_pk" PRIMARY KEY("destination_id","day"),
	CONSTRAINT "day_delivered_times_noted" CHECK ("day_delivered"."times_noted" >= 0)
);
--> statement-breakpoint
CREATE TABLE "noted_day" (
	"organisation_id" text NOT NULL,
	"day" date NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "noted_day_organisation_id_day_pk" PRIMARY KEY("organisation_id","day"),
	CONSTRAINT "noted_day_times" CHECK ("noted_day"."times" >= 1)
);
--> statement-breakpoint
ALTER TABLE "destination" ADD COLUMN "revision_day" date;--> statement-breakpoint
ALTER TABLE "day_delivered" ADD CONSTRAINT "day_delivered_destination_id_destination_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destination"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "noted_day" ADD CONSTRAINT "noted_day_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;