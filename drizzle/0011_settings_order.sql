-- The order of the settings: each provider, grouping, group, tracked brand and
-- question gets its place in it, counting from 0, which the import writes as
-- the settings file gives it. The rows from before take the order they were
-- listed in, by name, with the deleted questions last, until the next import.
ALTER TABLE "provider_setting" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "provider_setting" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "organisation_id" ORDER BY "provider" COLLATE "C") - 1 AS "position"
	FROM "provider_setting"
) AS "ranked"
WHERE "provider_setting"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "provider_setting" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "grouping" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "grouping" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "organisation_id" ORDER BY "name" COLLATE "C") - 1 AS "position"
	FROM "grouping"
) AS "ranked"
WHERE "grouping"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "grouping" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "group" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "grouping_id" ORDER BY "name" COLLATE "C") - 1 AS "position"
	FROM "group"
) AS "ranked"
WHERE "group"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "group" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tracked_brand" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "tracked_brand" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "organisation_id" ORDER BY "name" COLLATE "C") - 1 AS "position"
	FROM "tracked_brand"
) AS "ranked"
WHERE "tracked_brand"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "tracked_brand" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "question" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "question" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (
		PARTITION BY "organisation_id" ORDER BY "status" = 'deleted', "text" COLLATE "C"
	) - 1 AS "position"
	FROM "question"
) AS "ranked"
WHERE "question"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "question" ALTER COLUMN "position" SET NOT NULL;
