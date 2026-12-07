CREATE TABLE `response_cache` (
	`hash` text PRIMARY KEY NOT NULL,
	`virtual_key_id` text,
	`provider_id` text,
	`model` text NOT NULL,
	`status` integer NOT NULL,
	`content_type` text NOT NULL,
	`body` text NOT NULL,
	`prompt_tokens` integer,
	`completion_tokens` integer,
	`total_tokens` integer,
	`hits` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`virtual_key_id`) REFERENCES `virtual_keys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `response_cache_expires_idx` ON `response_cache` (`expires_at`);--> statement-breakpoint
ALTER TABLE `request_logs` ADD `cached` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `virtual_keys` ADD `cache_ttl_seconds` integer;