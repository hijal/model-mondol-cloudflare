CREATE TABLE `provider_catalog` (
	`slug` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`base_url` text NOT NULL,
	`env_var` text,
	`doc_url` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
