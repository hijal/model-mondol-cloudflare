import type { RequestHandler } from './$types';
import { exportDatabase } from '$lib/server/db/backup';

export const GET: RequestHandler = async () => {
	const bytes = new Uint8Array(await exportDatabase());
	const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
	return new Response(bytes, {
		headers: {
			'content-type': 'application/json',
			'content-disposition': `attachment; filename="model-mondol-${stamp}.json"`,
			'content-length': String(bytes.length)
		}
	});
};
