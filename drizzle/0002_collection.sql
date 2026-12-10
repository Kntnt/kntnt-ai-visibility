CREATE TYPE "public"."call_status" AS ENUM('waiting', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'complete');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('schedule', 'hand');--> statement-breakpoint
CREATE TABLE "answer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"call_id" uuid NOT NULL,
	"model_asked_for" text NOT NULL,
	"model_that_answered" text NOT NULL,
	"effort" text NOT NULL,
	"web_search" boolean NOT NULL,
	"location" text,
	"longest_answer" integer NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"answered_at" timestamp with time zone NOT NULL,
	"text" text NOT NULL,
	"source_references" jsonb NOT NULL,
	"finish_reason" text NOT NULL,
	"raw_finish_reason" text,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"searches" integer NOT NULL,
	"raw_responses" jsonb NOT NULL,
	CONSTRAINT "answer_callId_unique" UNIQUE("call_id")
);
--> statement-breakpoint
CREATE TABLE "call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"status" "call_status" NOT NULL,
	"attempts" integer NOT NULL,
	"last_error" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"searches" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" text NOT NULL,
	"day" date NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"status" "run_status" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_setting" ADD COLUMN "reported_model" text;--> statement-breakpoint
ALTER TABLE "answer" ADD CONSTRAINT "answer_call_id_call_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."call"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call" ADD CONSTRAINT "call_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call" ADD CONSTRAINT "call_question_id_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run" ADD CONSTRAINT "run_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "call_run_id_index" ON "call" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "run_organisation_id_started_at_index" ON "run" USING btree ("organisation_id","started_at");