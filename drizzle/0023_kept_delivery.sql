ALTER TABLE "destination" ADD COLUMN "delivery_body" text;--> statement-breakpoint
ALTER TABLE "destination" ADD COLUMN "delivery_made_after" jsonb;--> statement-breakpoint
-- A delivery being made has no body kept yet, so it is set aside, and the next is made anew, with an id of its own.
UPDATE "destination" SET "delivery_id" = NULL, "revision_day" = NULL, "attempts" = 0, "retry_at" = NULL WHERE "delivery_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "destination" ADD CONSTRAINT "destination_delivery_being_made" CHECK (num_nonnulls("destination"."delivery_id", "destination"."delivery_body", "destination"."delivery_made_after") in (0, 3));
