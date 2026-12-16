CREATE TABLE "latest_release" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"tag" text,
	CONSTRAINT "latest_release_one_row" CHECK ("latest_release"."id")
);
