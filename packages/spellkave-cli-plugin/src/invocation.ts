import { OperationError } from "@spellkave/tool-contracts/operation";

/** Subscribe for interrupts and return a function that removes this subscription. */
export interface OperationInterruptSource {
	subscribe(interrupt: () => void): () => void;
}

const processInterrupts: OperationInterruptSource = {
	subscribe(interrupt) {
		process.on("SIGINT", interrupt);
		return () => { process.removeListener("SIGINT", interrupt); };
	},
};

/**
 * Own one acquisition/run/close lifetime. Interrupts request cooperative cancellation;
 * settlement and asynchronous close are awaited before removing the listener.
 * A second interrupt warns on stderr and forces exit 130, bypassing cleanup.
 * Acquisition must clean up partial resources when it throws. A resource returned
 * after cancellation is still closed, without running the invocation body.
 */
export async function withOperationInvocation<Resource, Value>(
	options: {
		readonly signal?: AbortSignal;
		readonly interrupts?: OperationInterruptSource;
		/** Forced-exit diagnostic sink; defaults to process stderr. */
		readonly stderr?: (line: string) => void;
		/** Second-interrupt escape hatch; defaults to process.exit(130). */
		readonly exit?: (status: 130) => void;
		readonly open: (signal: AbortSignal) => Resource | Promise<Resource>;
		readonly close: (resource: Resource) => void | Promise<void>;
	},
	run: (resource: Resource, signal: AbortSignal) => Promise<Value>,
): Promise<Value> {
	const controller = new AbortController();
	const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
	const check = () => {
		if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
	};
	let interruptCount = 0;
	const unsubscribe = (options.interrupts ?? processInterrupts).subscribe(() => {
		interruptCount += 1;
		if (interruptCount === 1) controller.abort();
		else if (interruptCount === 2) {
			const message = "Interrupted again; forcing exit. Cleanup may be incomplete.";
			try {
				if (options.stderr) options.stderr(message);
				else process.stderr.write(`${message}\n`);
			} finally {
				(options.exit ?? process.exit)(130);
			}
		}
	});
	try {
		check();
		const resource = await options.open(signal);
		let value: Value;
		try {
			check();
			value = await run(resource, signal);
			check();
		} finally {
			await options.close(resource);
		}
		check();
		return value;
	} finally {
		unsubscribe();
	}
}
