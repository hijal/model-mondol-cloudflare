import { describe, expect, it } from 'vitest';
import { nextCronTime, validateCron } from './cron';

describe('cron', () => {
	it('validates expressions', () => {
		expect(validateCron('0 * * * *')).toBe(true);
		expect(validateCron('*/15 9-17 * * mon-fri')).toBe(true);
		expect(validateCron('0 0 1 jan *')).toBe(true);
		expect(validateCron('61 * * * *')).toBe(false);
		expect(validateCron('nope')).toBe(false);
		expect(validateCron('* * *')).toBe(false);
		expect(validateCron('0 0 1-5-999 * *')).toBe(false);
		expect(validateCron('0 0 * * */2/3')).toBe(false);
		expect(validateCron('banana 0 3 * * *')).toBe(false);
		expect(validateCron('0 0 31 2 *')).toBe(false);
		expect(validateCron('0 0 29 2 *')).toBe(true);
	});

	it('does not add Sunday on weekday step 1/2 and respects */1 wildcard', () => {
		const sat = new Date('2026-12-05T00:00:00Z');
		expect(nextCronTime('0 0 * * 1/2', sat)?.toISOString()).toBe('2026-12-07T00:00:00.000Z');
		expect(nextCronTime('0 3 */1 * 1', new Date('2026-12-04T07:00:00Z'))?.toISOString()).toBe(
			'2026-12-07T03:00:00.000Z'
		);
	});

	it('finds the next hourly run', () => {
		const next = nextCronTime('0 * * * *', new Date('2026-12-04T07:49:15Z'));
		expect(next?.toISOString()).toBe('2026-12-04T08:00:00.000Z');
	});

	it('never returns the current minute', () => {
		const next = nextCronTime('0 * * * *', new Date('2026-12-04T08:00:00Z'));
		expect(next?.toISOString()).toBe('2026-12-04T09:00:00.000Z');
	});

	it('honours steps, ranges and weekdays', () => {
		expect(nextCronTime('*/15 * * * *', new Date('2026-12-04T07:31:00Z'))?.toISOString()).toBe(
			'2026-12-04T07:45:00.000Z'
		);
		expect(nextCronTime('30 6 * * mon', new Date('2026-12-04T07:00:00Z'))?.toISOString()).toBe(
			'2026-12-07T06:30:00.000Z'
		);
		expect(nextCronTime('0 0 1 * *', new Date('2026-12-04T07:00:00Z'))?.toISOString()).toBe(
			'2027-01-01T00:00:00.000Z'
		);
	});
});
