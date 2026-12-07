import { beforeEach, describe, expect, it } from 'vitest';
import { db, getTestSqlite } from '../db/client';
import { comboTargets } from '../db/schema';
import {
	addComboTarget,
	createCombo,
	deleteCombo,
	moveComboTarget,
	removeComboTarget,
	setComboStrategy
} from './service';

beforeEach(() => {
	const sqlite = getTestSqlite();
	sqlite.pragma('foreign_keys = OFF');
	for (const t of ['combo_targets', 'combos']) {
		sqlite.exec(`DELETE FROM ${t}`);
	}
	sqlite.pragma('foreign_keys = ON');
});

function seedComboWithTarget() {
	const created = createCombo('chain');
	if (!created.ok) {
		throw new Error(created.error);
	}
	const added = addComboTarget(created.combo.id, 'groq', 'llama-3.3-70b-versatile');
	if (!added.ok) {
		throw new Error(added.error);
	}
	const target = db.select().from(comboTargets).all()[0];
	return { comboId: created.combo.id, targetId: target.id };
}

describe('combo mutators reject unknown ids', () => {
	it('combo-level mutators return true for a real combo, false for a missing one', () => {
		const { comboId } = seedComboWithTarget();

		expect(setComboStrategy(comboId, 'round-robin')).toBe(true);
		expect(setComboStrategy('missing', 'round-robin')).toBe(false);
		expect(deleteCombo('missing')).toBe(false);
		expect(deleteCombo(comboId)).toBe(true);
	});

	it('target-level mutators return true for a real target, false for a missing one', () => {
		const { targetId } = seedComboWithTarget();

		expect(moveComboTarget(targetId, 'up')).toBe(true);
		expect(moveComboTarget('missing', 'up')).toBe(false);
		expect(removeComboTarget('missing')).toBe(false);
		expect(removeComboTarget(targetId)).toBe(true);
	});
});
