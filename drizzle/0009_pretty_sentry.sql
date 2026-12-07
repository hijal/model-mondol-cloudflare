CREATE TABLE `connections` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_id` text NOT NULL,
	`key_ciphertext` text NOT NULL,
	`key_iv` text NOT NULL,
	`key_auth_tag` text NOT NULL,
	`key_last4` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`rate_limited_until` integer,
	`auth_failures` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `connections_provider_idx` ON `connections` (`provider_id`);--> statement-breakpoint
INSERT INTO `connections` (`id`, `provider_id`, `key_ciphertext`, `key_iv`, `key_auth_tag`, `key_last4`, `is_active`, `rate_limited_until`, `auth_failures`, `created_at`)
SELECT lower(hex(randomblob(12))), `id`, `key_ciphertext`, `key_iv`, `key_auth_tag`, `key_last4`, 1, `rate_limited_until`, 0, unixepoch() * 1000 FROM `providers`;--> statement-breakpoint
ALTER TABLE `combo_targets` ADD `connection_id` text REFERENCES connections(id);--> statement-breakpoint
ALTER TABLE `request_logs` ADD `connection_id` text REFERENCES connections(id);--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `key_ciphertext`;--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `key_iv`;--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `key_auth_tag`;--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `key_last4`;--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `rate_limited_until`;
