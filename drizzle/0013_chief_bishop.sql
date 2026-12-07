ALTER TABLE `request_logs` ADD `session_id` text;--> statement-breakpoint
CREATE INDEX `request_logs_session_idx` ON `request_logs` (`session_id`);