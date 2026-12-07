import { json, type RequestHandler } from '@sveltejs/kit';
import { findModelEntry } from '$lib/server/gateway/models-list';
import { HTTP_STATUS } from '$lib/http-status';

export const GET: RequestHandler = ({ locals, params }) => {
	const id = params.model ?? '';
	const entry = findModelEntry(locals.virtualKey!, id);
	if (!entry) {
		return json(
			{
				error: {
					message: `The model "${id}" does not exist or is not available to this key.`,
					type: 'invalid_request_error',
					code: 'model_not_found'
				}
			},
			{ status: HTTP_STATUS.NOT_FOUND }
		);
	}
	return json(entry);
};
