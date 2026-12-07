import type { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import type { VirtualKeyContext } from '$lib/server/auth/virtual-keys';
import type { StorageLike } from '$lib/server/db/client';
import type * as schema from '$lib/server/db/schema';

declare global {
	var __gatewayAlarm: (() => Promise<void>) | undefined;
	var __gatewayStorage: StorageLike | undefined;
	var __gatewayDb: DrizzleSqliteDODatabase<typeof schema> | undefined;
	var __gatewayInit: Promise<void> | undefined;

	namespace App {
		interface Locals {
			user: { id: string } | null;
			virtualKey: VirtualKeyContext | null;
		}

		interface PageData {
			user?: { id: string } | null;
		}
	}
}

export {};
