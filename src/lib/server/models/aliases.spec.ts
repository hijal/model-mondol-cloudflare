import { beforeEach, describe, expect, it } from 'vitest';
import { getTestSqlite } from '../db/client';
import { deleteAlias, expandAlias, resolveAlias, setAlias } from './aliases';

beforeEach(() => {
	getTestSqlite().exec('DELETE FROM model_aliases');
});

describe('model aliases', () => {
	it('sets, resolves and upserts an alias', () => {
		expect(setAlias('fast', 'groq/llama-3.3-70b-versatile').ok).toBe(true);
		expect(resolveAlias('fast')).toBe('groq/llama-3.3-70b-versatile');
		expect(expandAlias('fast')).toBe('groq/llama-3.3-70b-versatile');
		expect(expandAlias('groq/x')).toBe('groq/x');

		setAlias('fast', 'combo/premium');
		expect(resolveAlias('fast')).toBe('combo/premium');
	});

	it('rejects a bad alias or target', () => {
		expect(setAlias('has/slash', 'groq/x').ok).toBe(false);
		expect(setAlias('ok', 'not-a-ref').ok).toBe(false);
		expect(setAlias('loop', 'loop').ok).toBe(false);
	});

	it('never resolves a value containing a slash', () => {
		setAlias('fast', 'groq/x');
		expect(resolveAlias('groq/fast')).toBeNull();
	});

	it('deletes an alias', () => {
		setAlias('fast', 'groq/x');
		deleteAlias('fast');
		expect(resolveAlias('fast')).toBeNull();
	});
});
