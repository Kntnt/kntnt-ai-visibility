CREATE TYPE "public"."question_status" AS ENUM('active', 'paused', 'deleted');--> statement-breakpoint
CREATE TABLE "change_record" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "domain" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tracked_company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"pattern" text NOT NULL,
	CONSTRAINT "domain_trackedCompanyId_name_unique" UNIQUE("tracked_company_id","name")
);
--> statement-breakpoint
CREATE TABLE "group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grouping_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "group_groupingId_name_unique" UNIQUE("grouping_id","name"),
	CONSTRAINT "group_id_groupingId_unique" UNIQUE("id","grouping_id")
);
--> statement-breakpoint
CREATE TABLE "grouping" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "grouping_organisationId_name_unique" UNIQUE("organisation_id","name")
);
--> statement-breakpoint
CREATE TABLE "provider_setting" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"provider" text NOT NULL,
	"switched_on" boolean NOT NULL,
	"model" text NOT NULL,
	"effort" text NOT NULL,
	"web_search" boolean NOT NULL,
	"location" text,
	"longest_answer" integer NOT NULL,
	CONSTRAINT "provider_setting_organisationId_provider_unique" UNIQUE("organisation_id","provider")
);
--> statement-breakpoint
CREATE TABLE "question" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"text" text NOT NULL,
	"status" "question_status" NOT NULL,
	CONSTRAINT "question_organisationId_text_unique" UNIQUE("organisation_id","text")
);
--> statement-breakpoint
CREATE TABLE "question_group" (
	"question_id" uuid NOT NULL,
	"grouping_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	CONSTRAINT "question_group_question_id_grouping_id_pk" PRIMARY KEY("question_id","grouping_id")
);
--> statement-breakpoint
CREATE TABLE "schedule" (
	"organisation_id" text PRIMARY KEY NOT NULL,
	"times_a_week" integer NOT NULL,
	"time_of_day" time NOT NULL,
	CONSTRAINT "schedule_times_a_week" CHECK ("schedule"."times_a_week" between 1 and 7)
);
--> statement-breakpoint
CREATE TABLE "tracked_company" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"name" text NOT NULL,
	"own" boolean NOT NULL,
	"name_variants" text[] NOT NULL,
	CONSTRAINT "tracked_company_organisationId_name_unique" UNIQUE("organisation_id","name")
);
--> statement-breakpoint
ALTER TABLE "organisation" ADD COLUMN "time_zone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "change_record" ADD CONSTRAINT "change_record_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain" ADD CONSTRAINT "domain_tracked_company_id_tracked_company_id_fk" FOREIGN KEY ("tracked_company_id") REFERENCES "public"."tracked_company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_grouping_id_grouping_id_fk" FOREIGN KEY ("grouping_id") REFERENCES "public"."grouping"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grouping" ADD CONSTRAINT "grouping_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_setting" ADD CONSTRAINT "provider_setting_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question" ADD CONSTRAINT "question_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_group" ADD CONSTRAINT "question_group_question_id_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_group" ADD CONSTRAINT "question_group_group_id_grouping_id_group_id_grouping_id_fk" FOREIGN KEY ("group_id","grouping_id") REFERENCES "public"."group"("id","grouping_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_company" ADD CONSTRAINT "tracked_company_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_record_organisation_id_recorded_at_index" ON "change_record" USING btree ("organisation_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tracked_company_one_own" ON "tracked_company" USING btree ("organisation_id") WHERE "tracked_company"."own";