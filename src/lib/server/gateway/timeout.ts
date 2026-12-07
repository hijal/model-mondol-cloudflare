export interface AbortWithTimeout {
	signal: AbortSignal | undefined;
	done: () => void;
}

export function abortWithTimeout(
	clientSignal: AbortSignal | undefined,
	ms: number
): AbortWithTimeout {
	if (!(ms > 0)) {
		return { signal: clientSignal, done: () => {} };
	}

	const ctrl = new AbortController();
	let onAbort: (() => void) | undefined;
	if (clientSignal) {
		if (clientSignal.aborted) {
			ctrl.abort(clientSignal.reason);
		} else {
			onAbort = () => ctrl.abort(clientSignal.reason);
			clientSignal.addEventListener('abort', onAbort, { once: true });
		}
	}

	const timer = setTimeout(
		() => ctrl.abort(new DOMException(`no response within ${ms}ms`, 'TimeoutError')),
		ms
	);

	return {
		signal: ctrl.signal,
		done: () => {
			clearTimeout(timer);
			if (clientSignal && onAbort) {
				clientSignal.removeEventListener('abort', onAbort);
			}
		}
	};
}

export function isTimeout(err: unknown): boolean {
	return err instanceof Error && err.name === 'TimeoutError';
}
