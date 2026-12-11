/** Longer asked names get no suggestions: no catalogue name is that long. */
export const NEAREST_NAME_MAX_LENGTH = 128;

/**
 * Up to `limit` names most like `id`, nearest edit distance first. A name far
 * from `id` is left out unless one contains the other, so an answer never
 * lists the whole catalogue. Cost stays small for any input: an `id` longer
 * than `NEAREST_NAME_MAX_LENGTH` gets no suggestions, and a name whose length
 * alone puts it too far away is skipped before any distance is computed.
 */
export function nearestNames(id: string, names: Iterable<string>, limit = 5): string[] {
	if (id.length > NEAREST_NAME_MAX_LENGTH) return [];
	const wanted = id.toLowerCase();
	const reach = Math.max(2, Math.ceil(wanted.length / 2));
	const scored: { name: string; score: number }[] = [];
	for (const name of names) {
		const lower = name.toLowerCase();
		const contains = lower.includes(wanted) || wanted.includes(lower);
		// The edit distance is at least the length difference.
		if (!contains && Math.abs(lower.length - wanted.length) > reach) continue;
		const distance = editDistance(wanted, lower);
		if (!contains && distance > reach) continue;
		scored.push({ name, score: distance });
	}
	return scored
		.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
		.slice(0, limit)
		.map(({ name }) => name);
}

function editDistance(a: string, b: string): number {
	let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++)
			current[j] = Math.min(
				previous[j]! + 1,
				current[j - 1]! + 1,
				previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
		previous = current;
	}
	return previous[b.length]!;
}
