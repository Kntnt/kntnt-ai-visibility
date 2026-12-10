-- Nor is an answer ever removed: the database refuses to delete an answer, or
-- to empty the table, also when another table is emptied with CASCADE.
CREATE FUNCTION refuse_answer_removal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'An answer cannot be removed once it is stored.'
		USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER answer_refuse_delete BEFORE DELETE ON answer
	FOR EACH ROW EXECUTE FUNCTION refuse_answer_removal();
--> statement-breakpoint
CREATE TRIGGER answer_refuse_truncate BEFORE TRUNCATE ON answer
	FOR EACH STATEMENT EXECUTE FUNCTION refuse_answer_removal();
