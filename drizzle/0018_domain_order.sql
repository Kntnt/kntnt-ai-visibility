-- The order of the settings: each domain gets its place among its tracked
-- brand's domains, counting from 0, so that a new one goes last and the
-- settings file's order is kept. The domains from before take the order
-- they were listed in, by name.
ALTER TABLE "domain" ADD COLUMN "position" integer;--> statement-breakpoint
UPDATE "domain" SET "position" = "ranked"."position"
FROM (
	SELECT "id", row_number() OVER (PARTITION BY "tracked_brand_id" ORDER BY "name" COLLATE "C") - 1 AS "position"
	FROM "domain"
) AS "ranked"
WHERE "domain"."id" = "ranked"."id";--> statement-breakpoint
ALTER TABLE "domain" ALTER COLUMN "position" SET NOT NULL;
