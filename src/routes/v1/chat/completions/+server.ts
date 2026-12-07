import type { RequestHandler } from '@sveltejs/kit';
import { handleChatCompletions } from '$lib/server/gateway/chat';

export const POST: RequestHandler = ({ request, locals }) =>
	handleChatCompletions(request, locals.virtualKey!);
