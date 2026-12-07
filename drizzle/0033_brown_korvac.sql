ALTER TABLE `providers` ADD `spend_cap_mode` text DEFAULT 'enforce' NOT NULL;--> statement-breakpoint
ALTER TABLE `virtual_keys` ADD `daily_token_limit` integer;--> statement-breakpoint
ALTER TABLE `virtual_keys` ADD `daily_usd_limit` real;--> statement-breakpoint
ALTER TABLE `virtual_keys` ADD `budget_mode` text DEFAULT 'enforce' NOT NULL;