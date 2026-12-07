import { bindStorage, boundStorage, setTestSqlite, type StorageLike } from './client';
import { openTestDatabase, storageFromSqlite } from './test-storage';
import { DATABASE_PATH } from '../env';

const DEV_DATABASE_PATH = './data/dev.db';

export function bindDevStorage(): void {
	if (boundStorage()) {
		return;
	}
	const path = DATABASE_PATH === 'durable-object' ? DEV_DATABASE_PATH : DATABASE_PATH;
	const conn = openTestDatabase(path);
	setTestSqlite(conn);

	let timer: ReturnType<typeof setTimeout> | null = null;
	let at: number | null = null;
	const MAX_TIMEOUT_MS = 2_147_483_647;

	function armTimer(target: number): void {
		const remaining = target - Date.now();
		if (remaining > MAX_TIMEOUT_MS) {
			timer = setTimeout(() => armTimer(target), MAX_TIMEOUT_MS);
			return;
		}
		timer = setTimeout(
			() => {
				timer = null;
				at = null;
				globalThis.__gatewayAlarm?.().catch((err) => console.error('[dev] alarm failed:', err));
			},
			Math.max(0, remaining)
		);
	}

	const storage: StorageLike = {
		...storageFromSqlite(conn),
		setAlarm(time) {
			if (timer) {
				clearTimeout(timer);
			}
			at = new Date(time).getTime();
			armTimer(at);
		},
		getAlarm: () => at,
		deleteAlarm() {
			if (timer) {
				clearTimeout(timer);
			}
			timer = null;
			at = null;
		}
	};

	bindStorage(storage);
}
