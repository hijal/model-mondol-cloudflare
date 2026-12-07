ALTER TABLE `models` ADD `excluded` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `import_scope` text DEFAULT 'all' NOT NULL;