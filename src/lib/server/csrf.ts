const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const FORM_CONTENT_TYPES = new Set([
	'application/x-www-form-urlencoded',
	'multipart/form-data',
	'text/plain'
]);

export function crossSiteFormPost(request: Request, origin: string): boolean {
	if (!UNSAFE_METHODS.has(request.method)) {
		return false;
	}
	const reqOrigin = request.headers.get('origin');
	if (reqOrigin && reqOrigin !== origin) {
		return true;
	}
	const contentType = (request.headers.get('content-type') ?? '')
		.split(';', 1)[0]
		.trim()
		.toLowerCase();
	if (FORM_CONTENT_TYPES.has(contentType) || contentType === '') {
		return reqOrigin !== origin;
	}
	return false;
}
