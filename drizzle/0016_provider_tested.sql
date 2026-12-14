ALTER TABLE "provider_setting" ADD COLUMN "tested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "provider_setting" ADD COLUMN "model_that_answered_test" text;