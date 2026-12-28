ALTER TABLE "jobs" ADD COLUMN "parts_done" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "left_out_files" integer DEFAULT 0 NOT NULL;