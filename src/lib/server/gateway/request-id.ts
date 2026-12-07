import { nanoid } from 'nanoid';

const MAX_LEN = 128;

export function requestIdOf(request: Request): string {
	const raw = request.headers.get('x-request-id') ?? request.headers.get('x-correlation-id') ?? '';
	const clean = raw.replace(/[^\w.:@/-]/g, '').slice(0, MAX_LEN);
	return clean || `req_${nanoid(20)}`;
}

export function withRequestId(res: Response, requestId: string): Response {
	try {
		if (!res.headers.get('x-request-id')) {
			res.headers.set('x-request-id', requestId);
		}
	} catch {
		/* immutable headers — not worth cloning a streaming body over */
	}
	return res;
}
