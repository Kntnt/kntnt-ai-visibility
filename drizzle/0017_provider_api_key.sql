ALTER TABLE "provider_setting" ADD COLUMN "sealed_api_key" text;--> statement-breakpoint
ALTER TABLE "provider_setting" ADD COLUMN "api_key_last_four" text;--> statement-breakpoint
ALTER TABLE "provider_setting" ADD COLUMN "api_key_saved_at" timestamp with time zone;