import { describe, expect, it } from 'vitest';
import {
	ERROR_SOURCE_HEADER,
	GatewayError,
	errorSourceForType,
	gatewayErrorResponse
} from './resolve';

describe('errorSourceForType', () => {
	it('maps upstream failure types to "upstream" and the rest to "gateway"', () => {
		expect(errorSourceForType('upstream_error')).toBe('upstream');
		expect(errorSourceForType('no_healthy_target')).toBe('upstream');
		expect(errorSourceForType('invalid_request_error')).toBe('gateway');
		expect(errorSourceForType('permission_error')).toBe('gateway');
		expect(errorSourceForType('quota_exceeded')).toBe('gateway');
		expect(errorSourceForType(undefined)).toBe('gateway');
	});
});

describe('gatewayErrorResponse', () => {
	it('tags a GatewayError with its source and an unknown error as gateway', () => {
		const acl = gatewayErrorResponse(new GatewayError(403, 'nope', 'permission_error'));
		expect(acl.headers.get(ERROR_SOURCE_HEADER)).toBe('gateway');

		const up = gatewayErrorResponse(new GatewayError(502, 'boom', 'upstream_error'));
		expect(up.headers.get(ERROR_SOURCE_HEADER)).toBe('upstream');

		const oops = gatewayErrorResponse(new Error('unexpected'));
		expect(oops.status).toBe(500);
		expect(oops.headers.get(ERROR_SOURCE_HEADER)).toBe('gateway');
	});
});
