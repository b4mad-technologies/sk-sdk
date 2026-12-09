/** Independent dispatch acknowledgement and subscription inputs, with no server policy. */
export function dispatchGate() {
	let enter!: () => void;
	let finish!: () => void;
	const started = new Promise<void>((resolve) => { enter = resolve; });
	const settled = new Promise<void>((resolve) => { finish = resolve; });
	return {
		started,
		finish,
		async dispatch() {
			enter();
			await settled;
		},
	};
}
