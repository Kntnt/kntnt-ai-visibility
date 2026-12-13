CREATE TYPE "public"."link_purpose" AS ENUM('set-up', 'password');--> statement-breakpoint
CREATE TABLE "link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" "link_purpose" NOT NULL,
	"user_id" text,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "link_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "link_user_of_password_link" CHECK (("link"."purpose" = 'password') = ("link"."user_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_user_id_index" ON "link" USING btree ("user_id");