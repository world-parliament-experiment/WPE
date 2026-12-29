CREATE TABLE "category_subscriptions" (
	"user_id" integer NOT NULL,
	"category_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_subscriptions_user_id_category_id_pk" PRIMARY KEY("user_id","category_id")
);
--> statement-breakpoint
ALTER TABLE "category_subscriptions" ADD CONSTRAINT "category_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_subscriptions" ADD CONSTRAINT "category_subscriptions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "category_subscriptions_category_idx" ON "category_subscriptions" USING btree ("category_id");--> statement-breakpoint
-- Existing members start with the defaults: every global topic plus their own country's national topic.
INSERT INTO "category_subscriptions" ("user_id", "category_id")
SELECT u."id", c."id" FROM "users" u
JOIN "categories" c ON c."scope" = 'global' OR (c."scope" = 'national' AND c."country_code" = u."country")
ON CONFLICT DO NOTHING;
