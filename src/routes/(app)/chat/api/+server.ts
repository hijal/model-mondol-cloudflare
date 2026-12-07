import type { RequestHandler } from './$types';
import { INTERNAL_CONTEXT } from '$lib/server/auth/virtual-keys';
import { handleChatCompletions } from '$lib/server/gateway/chat';

export const POST: RequestHandler = ({ request }) =>
	handleChatCompletions(request, INTERNAL_CONTEXT);
