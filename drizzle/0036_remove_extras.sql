UPDATE `combos` SET `strategy` = 'priority' WHERE `strategy` NOT IN ('priority', 'round-robin');
--> statement-breakpoint
ALTER TABLE `combos` DROP COLUMN `mode`;
--> statement-breakpoint
ALTER TABLE `combos` DROP COLUMN `last_good_target_id`;
--> statement-breakpoint
ALTER TABLE `combo_targets` DROP COLUMN `weight`;
--> statement-breakpoint
ALTER TABLE `combo_targets` DROP COLUMN `purpose`;
--> statement-breakpoint
ALTER TABLE `providers` DROP COLUMN `tags`;
--> statement-breakpoint
ALTER TABLE `response_cache` DROP COLUMN `embedding`;
--> statement-breakpoint
DROP TABLE IF EXISTS `audit_log`;
--> statement-breakpoint
DELETE FROM `settings` WHERE `key` IN ('chaos_rate', 'chaos_class', 'context_summarize', 'context_summary_model', 'accent_color', 'semantic_cache', 'semantic_cache_model', 'semantic_cache_threshold', 'admin_api_token_hash', 'pool_strategy', 'budget_alert_percent', 'alert_webhook_url', 'alert_webhook_kind', 'alert_events', 'onboarding_dismissed', 'favorite_providers');
