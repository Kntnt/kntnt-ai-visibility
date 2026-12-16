CREATE TABLE "worker_heartbeat" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"noted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "worker_heartbeat_one_row" CHECK ("worker_heartbeat"."id")
);
--> statement-breakpoint
ALTER TABLE "analysis_failure" ADD COLUMN "failing_since" timestamp with time zone;--> statement-breakpoint
-- A failure kept before has been failing since its latest error at least.
UPDATE "analysis_failure" SET "failing_since" = "failed_at";--> statement-breakpoint
ALTER TABLE "analysis_failure" ALTER COLUMN "failing_since" SET NOT NULL;