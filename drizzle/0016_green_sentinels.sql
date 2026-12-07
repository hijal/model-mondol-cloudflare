CREATE TABLE `quota_snapshots` (
	`connection_id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`limit_requests` integer,
	`remaining_requests` integer,
	`reset_requests_at` integer,
	`limit_tokens` integer,
	`remaining_tokens` integer,
	`reset_tokens_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade
);
