ALTER TABLE `models` ADD `locked_until` integer;--> statement-breakpoint
ALTER TABLE `providers` ADD `circuit_state` text DEFAULT 'closed' NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `circuit_failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `circuit_opened_at` integer;--> statement-breakpoint
ALTER TABLE `providers` ADD `rate_limited_until` integer;