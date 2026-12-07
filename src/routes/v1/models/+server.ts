import { json, type RequestHandler } from '@sveltejs/kit';
import { listModelEntries, parseCapabilities } from '$lib/server/gateway/models-list';

const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

export const GET: RequestHandler = ({ locals, url }) => {
	const p = url.searchParams;
	const type = p.get('type');
	const object =
		type === 'embedding' || type === 'model' || type === 'moderation' ? type : undefined;

	return json({
		object: 'list',
		data: listModelEntries(locals.virtualKey!, {
			object,
			free: TRUTHY.has((p.get('free') ?? '').toLowerCase()),
			provider: p.get('provider')?.trim() || undefined,
			capabilities: parseCapabilities(p.get('capability'))
		})
	});
};
