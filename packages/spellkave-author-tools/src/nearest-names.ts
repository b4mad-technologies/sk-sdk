/**
 * Up to `limit` names most like `id`, nearest edit distance first. A name far
 * from `id` is left out unless one contains the other, so an answer never
 * lists the whole catalogue.
 */
export function nearestNames(id: string, names: Iterable<string>, limit = 5): string[] {
	const wanted = id.toLowerCase();
	const scored: { name: string; score: number }[] = [];
	for (const name of names) {
		const lower = name.toLowerCase();
		const contains = lower.includes(wanted) || wanted.includes(lower);
		const distance = editDistance(wanted, lower);
		// A name far from the asked one is noise, not a suggestion.
		if (!contains && distance > Math.max(2, Math.ceil(wanted.length / 2))) continue;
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
