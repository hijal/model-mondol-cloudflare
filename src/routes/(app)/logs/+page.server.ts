import type { PageServerLoad } from './$types';
import { listRequestLogs, sessionSummary } from '$lib/server/logs/service';

const PAGE_SIZE = 100;

export const load: PageServerLoad = ({ url }) => {
	const pageNum = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
	const session = url.searchParams.get('session') ?? '';
	const rows = listRequestLogs({
		limit: PAGE_SIZE + 1,
		offset: (pageNum - 1) * PAGE_SIZE,
		sessionId: session || undefined
	});
	const hasNext = rows.length > PAGE_SIZE;

	return {
		logs: rows.slice(0, PAGE_SIZE),
		page: pageNum,
		hasNext,
		session,
		sessionSummary: session ? sessionSummary(session) : null
	};
};
