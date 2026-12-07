CREATE TABLE `connection_affinity` (
	`affinity_key` text NOT NULL,
	`provider_id` text NOT NULL,
	`connection_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`affinity_key`, `provider_id`),
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
