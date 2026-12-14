-- Change records as data: from 0.4.0 a record holds what changed, the item it
-- changed, its values before and after, and who made it, and its words are
-- made from them in the reader's language. The records already stored keep
-- their English descriptions, word for word, and hold no data. The number
-- orders the records made at once in the order they were made.
ALTER TABLE "change_record" ALTER COLUMN "description" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "number" integer NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "change_record_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "change" text;--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "item" jsonb;--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "before" jsonb;--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "after" jsonb;--> statement-breakpoint
ALTER TABLE "change_record" ADD COLUMN "made_by" jsonb;--> statement-breakpoint
ALTER TABLE "change_record" ADD CONSTRAINT "change_record_data_or_description" CHECK (("change_record"."description" is null and "change_record"."change" is not null and "change_record"."made_by" is not null) or ("change_record"."description" is not null and "change_record"."change" is null and "change_record"."made_by" is null));