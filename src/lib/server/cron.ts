interface CronFields {
	minute: Set<number>;
	hour: Set<number>;
	dayOfMonth: Set<number>;
	month: Set<number>;
	dayOfWeek: Set<number>;
	domStar: boolean;
	dowStar: boolean;
}

const RANGES: [number, number][] = [
	[0, 59],
	[0, 23],
	[1, 31],
	[1, 12],
	[0, 7]
];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function named(value: string, index: number): string {
	const v = value.toLowerCase();
	if (index === 3) {
		const i = MONTHS.indexOf(v);
		if (i >= 0) {
			return String(i + 1);
		}
	}
	if (index === 4) {
		const i = DAYS.indexOf(v);
		if (i >= 0) {
			return String(i);
		}
	}
	return value;
}

function toInt(value: string, index: number): number {
	const n = named(value, index);
	if (!/^\d+$/.test(n)) {
		throw new Error(`bad value "${value}"`);
	}
	return Number(n);
}

function parseField(field: string, index: number): Set<number> {
	const [min, max] = RANGES[index];
	const stepMax = index === 4 ? 6 : max;
	const out = new Set<number>();
	for (const part of field.split(',')) {
		const slashParts = part.split('/');
		if (slashParts.length > 2) {
			throw new Error(`bad step "${part}"`);
		}
		const [rangePart, stepPart] = slashParts;
		const step = stepPart === undefined ? 1 : toInt(stepPart, -1);
		if (!Number.isInteger(step) || step < 1) {
			throw new Error(`bad step "${part}"`);
		}
		let lo: number;
		let hi: number;
		if (rangePart === '*') {
			lo = min;
			hi = stepMax;
		} else if (rangePart.includes('-')) {
			const dashParts = rangePart.split('-');
			if (dashParts.length !== 2) {
				throw new Error(`bad range "${part}"`);
			}
			lo = toInt(dashParts[0], index);
			hi = toInt(dashParts[1], index);
		} else {
			lo = toInt(rangePart, index);
			hi = stepPart === undefined ? lo : stepMax;
		}
		if (lo < min || hi > max || lo > hi) {
			throw new Error(`out of range "${part}"`);
		}
		for (let v = lo; v <= hi; v += step) {
			out.add(index === 4 && v === 7 ? 0 : v);
		}
	}
	return out;
}

function parseCron(expr: string): CronFields {
	let parts = expr.trim().split(/\s+/);
	if (parts.length === 6) {
		parseField(parts[0], 0);
		parts = parts.slice(1);
	}
	if (parts.length !== 5) {
		throw new Error('expected 5 fields');
	}
	return {
		minute: parseField(parts[0], 0),
		hour: parseField(parts[1], 1),
		dayOfMonth: parseField(parts[2], 2),
		month: parseField(parts[3], 3),
		dayOfWeek: parseField(parts[4], 4),
		domStar: parts[2] === '*' || parts[2] === '*/1',
		dowStar: parts[4] === '*' || parts[4] === '*/1'
	};
}

export function validateCron(expr: string): boolean {
	try {
		return nextCronTime(expr) !== null;
	} catch {
		return false;
	}
}

function dayMatches(f: CronFields, d: Date): boolean {
	const dom = f.dayOfMonth.has(d.getUTCDate());
	const dow = f.dayOfWeek.has(d.getUTCDay());
	if (f.domStar && f.dowStar) {
		return true;
	}
	if (f.domStar) {
		return dow;
	}
	if (f.dowStar) {
		return dom;
	}
	return dom || dow;
}

export function nextCronTime(expr: string, from: Date = new Date()): Date | null {
	const f = parseCron(expr);
	const d = new Date(from.getTime());
	d.setUTCSeconds(0, 0);
	d.setUTCMinutes(d.getUTCMinutes() + 1);
	const limit = from.getTime() + 1463 * 24 * 60 * 60 * 1000;
	while (d.getTime() <= limit) {
		if (!f.month.has(d.getUTCMonth() + 1)) {
			d.setUTCMonth(d.getUTCMonth() + 1, 1);
			d.setUTCHours(0, 0, 0, 0);
			continue;
		}
		if (!dayMatches(f, d)) {
			d.setUTCDate(d.getUTCDate() + 1);
			d.setUTCHours(0, 0, 0, 0);
			continue;
		}
		if (!f.hour.has(d.getUTCHours())) {
			d.setUTCHours(d.getUTCHours() + 1, 0, 0, 0);
			continue;
		}
		if (!f.minute.has(d.getUTCMinutes())) {
			d.setUTCMinutes(d.getUTCMinutes() + 1, 0, 0);
			continue;
		}
		return d;
	}
	return null;
}
