-- Each call keeps the text of the question it asked, so that an answer from
-- before a correction still shows how its question was worded. The calls from
-- before take their question's text today, which is the text they asked,
-- since no question could be corrected before. The answers are not changed.
ALTER TABLE "call" ADD COLUMN "question_text" text;--> statement-breakpoint
UPDATE "call" SET "question_text" = "question"."text"
FROM "question"
WHERE "call"."question_id" = "question"."id";--> statement-breakpoint
ALTER TABLE "call" ALTER COLUMN "question_text" SET NOT NULL;
