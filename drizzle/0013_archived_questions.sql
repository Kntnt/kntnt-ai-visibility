-- The glossary's words: a question no longer asked is archived, not deleted.
-- Renaming the value changes every such question at once and no answer, and
-- the change records keep their descriptions, in the words of their day.
ALTER TYPE "public"."question_status" RENAME VALUE 'deleted' TO 'archived';
