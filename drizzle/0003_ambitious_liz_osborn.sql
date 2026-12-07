CREATE TABLE `model_pricing` (
	`provider_slug` text NOT NULL,
	`model_key` text NOT NULL,
	`canonical_key` text NOT NULL,
	`input_cost` integer,
	`output_cost` integer,
	`is_free` integer DEFAULT false NOT NULL,
	`source` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`provider_slug`, `model_key`)
);
--> statement-breakpoint
CREATE INDEX `model_pricing_canonical_idx` ON `model_pricing` (`canonical_key`);--> statement-breakpoint
ALTER TABLE `models` ADD `cost_estimated` integer DEFAULT false NOT NULL;