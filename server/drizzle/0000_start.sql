CREATE EXTENSION IF NOT EXISTS vector SCHEMA public;--> statement-breakpoint
CREATE TABLE "builds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'reading' NOT NULL,
	"commit" text,
	"percent" integer DEFAULT 0 NOT NULL,
	"spent" numeric(12, 6) DEFAULT 0 NOT NULL,
	"reserved" numeric(12, 6) DEFAULT 0 NOT NULL,
	"limit" numeric(12, 6) NOT NULL,
	"minutes_left" integer,
	"weekly_use" double precision,
	"error" text,
	"checkpoint" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"component_id" uuid,
	"file_id" uuid,
	"start_line" integer,
	"end_line" integer,
	"names" text DEFAULT '' NOT NULL,
	"text" text NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "chunks"."names"), 'A') || setweight(to_tsvector('english', "chunks"."text"), 'B')) STORED NOT NULL,
	"embedding" vector(384)
);
--> statement-breakpoint
CREATE TABLE "components" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"system_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"lines" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"folders" text[] DEFAULT '{}' NOT NULL,
	"code_hash" text,
	"explanation" text DEFAULT '' NOT NULL,
	"explained_hash" text,
	"owner_text" text,
	"owner_saw_hash" text,
	"owner_edited_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_file_id" uuid NOT NULL,
	"to_file_id" uuid NOT NULL,
	"from_symbol_id" uuid,
	"to_symbol_id" uuid,
	"weight" integer DEFAULT 1 NOT NULL,
	"certainty" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"component_id" uuid,
	"path" text NOT NULL,
	"language" text,
	"lines" integer NOT NULL,
	"hash" text NOT NULL,
	"content" text NOT NULL,
	"misread" boolean DEFAULT false NOT NULL,
	"explanation" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_app" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"app_id" bigint NOT NULL,
	"slug" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_encrypted" text NOT NULL,
	"private_key_encrypted" text NOT NULL,
	"webhook_secret_encrypted" text NOT NULL,
	CONSTRAINT "github_app_single_row" CHECK ("github_app"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"repository_id" uuid NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"claim" uuid,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lookups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"question" text NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" jsonb,
	"closest" jsonb
);
--> statement-breakpoint
CREATE TABLE "outside_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"github_id" bigint NOT NULL,
	"login" text NOT NULL,
	CONSTRAINT "owner_single_row" CHECK ("owner"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "repositories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"github_id" bigint NOT NULL,
	"installation_id" bigint NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"default_branch" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"mapped_commit" text,
	"mapped_at" timestamp with time zone,
	"latest_commit" text,
	"build_limit" numeric(12, 6) DEFAULT 20 NOT NULL,
	"agent_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repositories_githubId_unique" UNIQUE("github_id"),
	CONSTRAINT "repositories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"claude_access" text,
	"api_key_encrypted" text,
	"api_key_ending" text,
	"subscription_token_encrypted" text,
	"subscription_until" timestamp with time zone,
	"monthly_limit" numeric(12, 6) DEFAULT 50 NOT NULL,
	CONSTRAINT "settings_single_row" CHECK ("settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "setup" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"code_hash" text,
	"state_hash" text,
	"state_expires_at" timestamp with time zone,
	CONSTRAINT "setup_single_row" CHECK ("setup"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "spending" (
	"month" text PRIMARY KEY NOT NULL,
	"spent" numeric(12, 6) DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "symbols" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"start_line" integer NOT NULL,
	"end_line" integer NOT NULL,
	"exported" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "systems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"name" text NOT NULL,
	"explanation" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "builds" ADD CONSTRAINT "builds_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_component_id_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."components"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "components" ADD CONSTRAINT "components_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "components" ADD CONSTRAINT "components_system_id_systems_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."systems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_from_file_id_files_id_fk" FOREIGN KEY ("from_file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_to_file_id_files_id_fk" FOREIGN KEY ("to_file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_from_symbol_id_symbols_id_fk" FOREIGN KEY ("from_symbol_id") REFERENCES "public"."symbols"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_to_symbol_id_symbols_id_fk" FOREIGN KEY ("to_symbol_id") REFERENCES "public"."symbols"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_component_id_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."components"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookups" ADD CONSTRAINT "lookups_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outside_connections" ADD CONSTRAINT "outside_connections_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outside_connections" ADD CONSTRAINT "outside_connections_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "symbols" ADD CONSTRAINT "symbols_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "symbols" ADD CONSTRAINT "symbols_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "systems" ADD CONSTRAINT "systems_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "builds_repository_id_created_at_index" ON "builds" USING btree ("repository_id","created_at");--> statement-breakpoint
CREATE INDEX "chunks_repository_id_index" ON "chunks" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "chunks_component_id_index" ON "chunks" USING btree ("component_id");--> statement-breakpoint
CREATE INDEX "chunks_file_id_index" ON "chunks" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "chunks_search_index" ON "chunks" USING gin ("search");--> statement-breakpoint
CREATE INDEX "components_repository_id_index" ON "components" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "components_system_id_index" ON "components" USING btree ("system_id");--> statement-breakpoint
CREATE INDEX "connections_repository_id_index" ON "connections" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "connections_from_file_id_index" ON "connections" USING btree ("from_file_id");--> statement-breakpoint
CREATE INDEX "connections_to_file_id_index" ON "connections" USING btree ("to_file_id");--> statement-breakpoint
CREATE INDEX "connections_from_symbol_id_index" ON "connections" USING btree ("from_symbol_id");--> statement-breakpoint
CREATE INDEX "connections_to_symbol_id_index" ON "connections" USING btree ("to_symbol_id");--> statement-breakpoint
CREATE UNIQUE INDEX "files_repository_id_path_index" ON "files" USING btree ("repository_id","path");--> statement-breakpoint
CREATE INDEX "files_component_id_index" ON "files" USING btree ("component_id");--> statement-breakpoint
CREATE INDEX "jobs_repository_id_index" ON "jobs" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "jobs_status_run_after_index" ON "jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_one_queued" ON "jobs" USING btree ("repository_id") WHERE "jobs"."status" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_one_running" ON "jobs" USING btree ("repository_id") WHERE "jobs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "lookups_repository_id_asked_at_index" ON "lookups" USING btree ("repository_id","asked_at");--> statement-breakpoint
CREATE INDEX "outside_connections_repository_id_index" ON "outside_connections" USING btree ("repository_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outside_connections_file_id_name_index" ON "outside_connections" USING btree ("file_id","name");--> statement-breakpoint
CREATE INDEX "symbols_file_id_index" ON "symbols" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "symbols_repository_id_name_index" ON "symbols" USING btree ("repository_id","name");--> statement-breakpoint
CREATE INDEX "systems_repository_id_index" ON "systems" USING btree ("repository_id");