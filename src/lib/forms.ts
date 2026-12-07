import type { ActionResult } from '@sveltejs/kit';

type Data = Record<string, unknown>;

export function resultData(result: ActionResult): Data {
	return result.type === 'success' || result.type === 'failure'
		? ((result.data as Data) ?? {})
		: {};
}

export function resultError(result: ActionResult, fallback = 'Something went wrong'): string {
	if (result.type === 'error') {
		const msg =
			result.error && typeof result.error === 'object' && 'message' in result.error
				? String((result.error as { message?: unknown }).message ?? '')
				: '';
		if (/failed to fetch|networkerror|load failed/i.test(msg)) {
			return 'Could not reach the server. Check that it is running and try again.';
		}
		return msg || fallback;
	}
	const d = resultData(result);
	return typeof d.error === 'string' ? d.error : fallback;
}
