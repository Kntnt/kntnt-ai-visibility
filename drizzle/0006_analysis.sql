CREATE TYPE "public"."hit_kind" AS ENUM('mention', 'citation');--> statement-breakpoint
CREATE TABLE "analysis_failure" (
	"organisation_id" text PRIMARY KEY NOT NULL,
	"failed_at" timestamp with time zone NOT NULL,
	"error" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analysis_record" (
	"answer_id" uuid PRIMARY KEY NOT NULL,
	"rules_version" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"answer_id" uuid NOT NULL,
	"kind" "hit_kind" NOT NULL,
	"tracked_company_id" uuid NOT NULL,
	"name_variant" text,
	"domain_id" uuid,
	"address" text,
	CONSTRAINT "hit_mention_or_citation" CHECK (case "hit"."kind" when 'mention' then "hit"."name_variant" is not null and "hit"."domain_id" is null and "hit"."address" is null else "hit"."name_variant" is null and "hit"."domain_id" is not null and "hit"."address" is not null end)
);
--> statement-breakpoint
ALTER TABLE "analysis_failure" ADD CONSTRAINT "analysis_failure_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analysis_record" ADD CONSTRAINT "analysis_record_answer_id_answer_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."answer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hit" ADD CONSTRAINT "hit_answer_id_answer_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."answer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hit" ADD CONSTRAINT "hit_tracked_company_id_tracked_company_id_fk" FOREIGN KEY ("tracked_company_id") REFERENCES "public"."tracked_company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hit" ADD CONSTRAINT "hit_domain_id_domain_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domain"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hit_one_mention" ON "hit" USING btree ("answer_id","tracked_company_id","name_variant") WHERE "hit"."kind" = 'mention';--> statement-breakpoint
CREATE UNIQUE INDEX "hit_one_citation" ON "hit" USING btree ("answer_id","domain_id","address") WHERE "hit"."kind" = 'citation';--> statement-breakpoint
CREATE INDEX "hit_answer_id_index" ON "hit" USING btree ("answer_id");--> statement-breakpoint
CREATE INDEX "hit_tracked_company_id_index" ON "hit" USING btree ("tracked_company_id");--> statement-breakpoint
CREATE INDEX "hit_domain_id_index" ON "hit" USING btree ("domain_id");