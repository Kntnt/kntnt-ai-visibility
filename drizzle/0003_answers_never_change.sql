-- An answer never changes once it is stored: the database refuses any update of one.
CREATE FUNCTION refuse_answer_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'An answer cannot be changed once it is stored (answer %).', OLD.id
		USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER answer_refuse_update BEFORE UPDATE ON answer
	FOR EACH ROW EXECUTE FUNCTION refuse_answer_update();
