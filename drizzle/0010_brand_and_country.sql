-- The glossary's words: a tracked company is a tracked brand, and the location
-- a provider's web search acts from is its country. Only names change, never a
-- stored value, so the answers stay as they were stored.
ALTER TABLE "tracked_company" RENAME TO "tracked_brand";--> statement-breakpoint
ALTER TABLE "tracked_brand" RENAME CONSTRAINT "tracked_company_pkey" TO "tracked_brand_pkey";--> statement-breakpoint
ALTER TABLE "tracked_brand" RENAME CONSTRAINT "tracked_company_organisationId_name_unique" TO "tracked_brand_organisationId_name_unique";--> statement-breakpoint
ALTER TABLE "tracked_brand" RENAME CONSTRAINT "tracked_company_organisation_id_organisation_id_fk" TO "tracked_brand_organisation_id_organisation_id_fk";--> statement-breakpoint
ALTER INDEX "tracked_company_one_own" RENAME TO "tracked_brand_one_own";--> statement-breakpoint
ALTER TABLE "domain" RENAME COLUMN "tracked_company_id" TO "tracked_brand_id";--> statement-breakpoint
ALTER TABLE "domain" RENAME CONSTRAINT "domain_trackedCompanyId_name_unique" TO "domain_trackedBrandId_name_unique";--> statement-breakpoint
ALTER TABLE "domain" RENAME CONSTRAINT "domain_tracked_company_id_tracked_company_id_fk" TO "domain_tracked_brand_id_tracked_brand_id_fk";--> statement-breakpoint
ALTER TABLE "hit" RENAME COLUMN "tracked_company_id" TO "tracked_brand_id";--> statement-breakpoint
ALTER TABLE "hit" RENAME CONSTRAINT "hit_tracked_company_id_tracked_company_id_fk" TO "hit_tracked_brand_id_tracked_brand_id_fk";--> statement-breakpoint
ALTER INDEX "hit_tracked_company_id_index" RENAME TO "hit_tracked_brand_id_index";--> statement-breakpoint
ALTER TABLE "provider_setting" RENAME COLUMN "location" TO "country";--> statement-breakpoint
ALTER TABLE "answer" RENAME COLUMN "location" TO "country";--> statement-breakpoint
-- The change records keep their descriptions, in the words of their day.
UPDATE "change_record" SET "kind" = 'tracked-brand' WHERE "kind" = 'tracked-company';
