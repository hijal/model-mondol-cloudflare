PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_model_pricing` (
	`provider_slug` text NOT NULL,
	`model_key` text NOT NULL,
	`canonical_key` text NOT NULL,
	`input_cost` real,
	`output_cost` real,
	`is_free` integer DEFAULT false NOT NULL,
	`source` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`provider_slug`, `model_key`)
);
--> statement-breakpoint
INSERT INTO `__new_model_pricing`("provider_slug", "model_key", "canonical_key", "input_cost", "output_cost", "is_free", "source", "updated_at") SELECT "provider_slug", "model_key", "canonical_key", "input_cost", "output_cost", "is_free", "source", "updated_at" FROM `model_pricing`;--> statement-breakpoint
DROP TABLE `model_pricing`;--> statement-breakpoint
ALTER TABLE `__new_model_pricing` RENAME TO `model_pricing`;--> statement-breakpoint
PRAGMA defer_foreign_keys=OFF;--> statement-breakpoint
CREATE INDEX `model_pricing_canonical_idx` ON `model_pricing` (`canonical_key`);--> statement-breakpoint
CREATE TABLE `__new_models` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`model_id` text NOT NULL,
	`display_name` text NOT NULL,
	`context_length` integer,
	`max_output` integer,
	`input_cost` real,
	`output_cost` real,
	`modalities` text,
	`capabilities` text,
	`is_free` integer DEFAULT false NOT NULL,
	`excluded` integer DEFAULT false NOT NULL,
	`cost_estimated` integer DEFAULT false NOT NULL,
	`health` text DEFAULT 'untested' NOT NULL,
	`last_latency_ms` integer,
	`last_checked_at` integer,
	`last_synced_at` integer,
	`missing` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_models`("id", "provider_id", "model_id", "display_name", "context_length", "max_output", "input_cost", "output_cost", "modalities", "capabilities", "is_free", "excluded", "cost_estimated", "health", "last_latency_ms", "last_checked_at", "last_synced_at", "missing", "created_at", "updated_at") SELECT "id", "provider_id", "model_id", "display_name", "context_length", "max_output", "input_cost", "output_cost", "modalities", "capabilities", "is_free", "excluded", "cost_estimated", "health", "last_latency_ms", "last_checked_at", "last_synced_at", "missing", "created_at", "updated_at" FROM `models`;--> statement-breakpoint
DROP TABLE `models`;--> statement-breakpoint
ALTER TABLE `__new_models` RENAME TO `models`;--> statement-breakpoint
CREATE UNIQUE INDEX `models_provider_model_uq` ON `models` (`provider_id`,`model_id`);