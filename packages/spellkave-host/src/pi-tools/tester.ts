import { spawn } from "node:child_process";
import { Type } from "typebox";

// The extension of `sk agent tester`. It is a test harness, not a world tool: it opens
// no world and holds no credential. It narrows what the model can ask for; it is not a sandbox.

/** Set on every sk the tool starts; `sk agent` refuses to start another agent under it. */
export const SK_AGENT_TOOL_ENV = "SK_AGENT_TOOL";
const MAX_STREAM_CHARS = 40_000;
const TIMEOUT_MS = 10 * 60_000;

/** What one sk command returned. */
export interface SkRun { exitCode: number; stdout: string; stderr: string }
/** Process port of the sk tool; arguments are passed literally. */
export type RunSk = (command: readonly string[], args: readonly string[], signal?: AbortSignal) => Promise<SkRun>;

/** The arguments after `sk`, or an error for anything that is not an sk invocation. */
export function skArguments(argv: unknown): string[] {
	if (!Array.isArray(argv) || !argv.every(item => typeof item === "string" && !item.includes("\0")) || argv[0] !== "sk") {
		throw new Error('refused: this tool only runs sk. Pass argv as an array starting with "sk", for example ["sk","help"].');
	}
	return (argv as string[]).slice(1);
}

/** Keep both ends of a long stream: errors are usually last. */
function bounded() {
	let head = "", tail = "", dropped = 0;
	const half = MAX_STREAM_CHARS / 2;
	return {
		add(chunk: string) {
			const room = half - head.length;
			head += chunk.slice(0, room);
			tail += chunk.slice(room);
			if (tail.length > half) { dropped += tail.length - half; tail = tail.slice(-half); }
		},
		text: () => dropped ? `${head}\n[... ${dropped} characters omitted ...]\n${tail}` : head + tail,
	};
}

/** `command` is the launcher's own sk invocation, e.g. [node, .../bin/sk.js]. */
export const runSk: RunSk = (command, args, signal) => new Promise((resolve, reject) => {
	const child = spawn(command[0]!, [...command.slice(1), ...args], {
		shell: false, stdio: ["ignore", "pipe", "pipe"], signal, timeout: TIMEOUT_MS,
		env: { ...process.env, [SK_AGENT_TOOL_ENV]: "1" },
	});
	const stdout = bounded(), stderr = bounded();
	child.stdout.setEncoding("utf8").on("data", stdout.add);
	child.stderr.setEncoding("utf8").on("data", stderr.add);
	let drain: NodeJS.Timeout | undefined;
	child.once("error", reject);
	const done = (code: number | null) => {
		clearTimeout(drain);
		child.stdout.destroy(); child.stderr.destroy();
		resolve({ exitCode: code ?? 1, stdout: stdout.text(), stderr: stderr.text() });
	};
	// A background process started by sk may keep the pipes open after sk has exited.
	child.once("exit", code => { drain = setTimeout(done, 1_000, code); });
	child.once("close", done);
});

/** The part of the Pi extension API the tester uses. */
export interface TesterPiApi {
	registerFlag(name: string, options: { description: string; type: "string" }): void;
	getFlag(name: string): string | boolean | undefined;
	registerTool(tool: {
		name: string;
		label: string;
		description: string;
		parameters: unknown;
		execute(id: string, args: unknown, signal?: AbortSignal): Promise<{ content: { type: "text"; text: string }[]; details: { exitCode: number } }>;
	}): void;
}

function skCommand(flag: unknown): string[] {
	let value: unknown;
	try { value = JSON.parse(String(flag)); } catch { /* reported below */ }
	if (!Array.isArray(value) || value.length === 0 || !value.every(item => typeof item === "string")) {
		throw new Error("The sk command is not configured. Start this extension with sk agent tester.");
	}
	return value as string[];
}

/** Pi entry point registering one tool, `sk`, that runs the sk CLI without a shell. */
export default function tester(pi: TesterPiApi, run: RunSk = runSk) {
	pi.registerFlag("sk-cli", { description: "JSON argv of the sk CLI to run; set by sk agent tester", type: "string" });
	pi.registerTool({
		name: "sk",
		label: "sk",
		description: 'Run one sk command and get its exit code, stdout and stderr. argv is the command as an array starting with "sk", for example ["sk","help"] or ["sk","docs","--query","first world"]. There is no shell: no pipes, redirects, globs or variables.',
		parameters: Type.Object({ argv: Type.Array(Type.String(), { minItems: 1 }) }),
		async execute(_id, input, signal) {
			const args = skArguments((input as { argv?: unknown } | undefined)?.argv);
			const result = await run(skCommand(pi.getFlag("sk-cli")), args, signal);
			const text = [`exit code: ${result.exitCode}`, "stdout:", result.stdout, "stderr:", result.stderr].join("\n");
			return { content: [{ type: "text", text }], details: { exitCode: result.exitCode } };
		},
	});
}
