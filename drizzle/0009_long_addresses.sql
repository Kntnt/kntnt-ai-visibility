DROP INDEX "hit_one_citation";--> statement-breakpoint
CREATE UNIQUE INDEX "hit_one_citation" ON "hit" USING btree ("answer_id","domain_id",md5("address")) WHERE "hit"."kind" = 'citation';