CREATE TABLE `request_logs_new` (
	`id` text PRIMARY KEY NOT NULL,
	`virtual_key_id` text,
	`provider_id` text,
	`model` text,
	`endpoint` text NOT NULL,
	`status_code` integer,
	`ok` integer DEFAULT false NOT NULL,
	`stream` integer DEFAULT false NOT NULL,
	`latency_ms` integer,
	`ttft_ms` integer,
	`prompt_tokens` integer,
	`completion_tokens` integer,
	`total_tokens` integer,
	`error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`stripped_fields` text,
	`connection_id` text,
	`cost_usd` real,
	`saved_usd` real,
	`session_id` text,
	`dropped_messages` integer,
	`cached` integer DEFAULT false NOT NULL,
	`redacted_secrets` integer,
	`kept_fields` text,
	`request_body` text,
	`trimmed_tool_chars` integer,
	`request_id` text,
	FOREIGN KEY (`virtual_key_id`) REFERENCES `virtual_keys`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint
INSERT INTO `request_logs_new` ("id", "virtual_key_id", "provider_id", "model", "endpoint", "status_code", "ok", "stream", "latency_ms", "ttft_ms", "prompt_tokens", "completion_tokens", "total_tokens", "error", "created_at", "stripped_fields", "connection_id", "cost_usd", "saved_usd", "session_id", "dropped_messages", "cached", "redacted_secrets", "kept_fields", "request_body", "trimmed_tool_chars", "request_id") SELECT "id", "virtual_key_id", "provider_id", "model", "endpoint", "status_code", "ok", "stream", "latency_ms", "ttft_ms", "prompt_tokens", "completion_tokens", "total_tokens", "error", "created_at", "stripped_fields", "connection_id", "cost_usd", "saved_usd", "session_id", "dropped_messages", "cached", "redacted_secrets", "kept_fields", "request_body", "trimmed_tool_chars", "request_id" FROM `request_logs`;--> statement-breakpoint
DROP TABLE `request_logs`;--> statement-breakpoint
ALTER TABLE `request_logs_new` RENAME TO `request_logs`;--> statement-breakpoint
CREATE INDEX `request_logs_created_at_idx` ON `request_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `request_logs_session_idx` ON `request_logs` (`session_id`);--> statement-breakpoint
CREATE INDEX `request_logs_request_id_idx` ON `request_logs` (`request_id`);--> statement-breakpoint
CREATE TABLE `combo_targets_new` (
	`id` text PRIMARY KEY NOT NULL,
	`combo_id` text NOT NULL,
	`provider_slug` text NOT NULL,
	`model_id` text NOT NULL,
	`connection_id` text,
	`weight` integer DEFAULT 1 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`purpose` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`combo_id`) REFERENCES `combos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint
INSERT INTO `combo_targets_new` ("id", "combo_id", "provider_slug", "model_id", "connection_id", "weight", "position", "purpose", "created_at") SELECT "id", "combo_id", "provider_slug", "model_id", "connection_id", "weight", "position", "purpose", "created_at" FROM `combo_targets`;--> statement-breakpoint
DROP TABLE `combo_targets`;--> statement-breakpoint
ALTER TABLE `combo_targets_new` RENAME TO `combo_targets`;--> statement-breakpoint
CREATE INDEX `combo_targets_combo_idx` ON `combo_targets` (`combo_id`);
