-- An image goes by its witness's rights statement and credit line unless it has its own. Images that had the witness's copied onto them, statement and credit line alike, lose the copy and follow their witness again.
UPDATE "pages" SET "rights" = NULL, "attribution" = NULL
FROM "witnesses"
WHERE "pages"."witness_id" = "witnesses"."id"
  AND "pages"."rights" IS NOT NULL
  AND "pages"."rights" = "witnesses"."image_rights"
  AND "pages"."attribution" IS NOT DISTINCT FROM "witnesses"."image_attribution";--> statement-breakpoint
-- An uploaded image with no statement anywhere is under the installation's licence now, and is copied: every work's archive is written again.
INSERT INTO "archive_queue" ("kind", "record_id") SELECT 'work-all', "id" FROM "works" ON CONFLICT DO NOTHING;
