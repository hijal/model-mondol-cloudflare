DROP TABLE IF EXISTS `response_cache`;
--> statement-breakpoint
DROP TABLE IF EXISTS `quota_snapshots`;
--> statement-breakpoint
DROP TABLE IF EXISTS `connection_affinity`;
--> statement-breakpoint
DROP TABLE IF EXISTS `model_catalog`;
--> statement-breakpoint
DROP TABLE IF EXISTS `model_pricing`;
--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `free_tier_requests`;
--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `free_tier_tokens`;
--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `monthly_usd_cap`;
--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `spend_cap_mode`;
--> statement-breakpoint
ALTER TABLE `models` DROP COLUMN `input_cost`;
--> statement-breakpoint
ALTER TABLE `models` DROP COLUMN `output_cost`;
--> statement-breakpoint
ALTER TABLE `models` DROP COLUMN `cost_estimated`;
--> statement-breakpoint
ALTER TABLE `models` DROP COLUMN `price_override`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `monthly_token_limit`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `monthly_usd_limit`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `daily_token_limit`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `daily_usd_limit`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `budget_mode`;
--> statement-breakpoint
ALTER TABLE `virtual_keys` DROP COLUMN `cache_ttl_seconds`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `cost_usd`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `saved_usd`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `dropped_messages`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `redacted_secrets`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `trimmed_tool_chars`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `cached`;
--> statement-breakpoint
ALTER TABLE `request_logs` DROP COLUMN `request_body`;
--> statement-breakpoint
DELETE FROM `settings` WHERE `key` IN ('catalog_health', 'context_truncate', 'tool_output_trim', 'tool_output_keep_last', 'tool_output_budget_chars', 'log_request_body', 'monthly_usd_ceiling', 'health_sweep', 'health_sweep_stale_hours', 'health_sweep_free_only', 'precise_tokenizer', 'redact_secrets', 'body_field_prefixes', 'model_defaults');
