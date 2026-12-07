import type { RequestHandler } from '@sveltejs/kit';
import { handleMessages } from '$lib/server/gateway/anthropic';

export const POST: RequestHandler = ({ request, locals }) =>
	handleMessages(request, locals.virtualKey!);
