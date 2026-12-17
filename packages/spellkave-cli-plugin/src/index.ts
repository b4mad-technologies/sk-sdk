// The `sk` plugin contract (ADR-0144 D-3, D-8).
//
// A plugin exports a command tree. Each verb holds a native operation and CLI
// metadata; the host derives flags/help and owns invocation, progress, rendering
// and exit status. Operations receive native ports, never SkContext or OutputSink.
// This package depends on no CLI implementation; host-only acquisition/renderers
// receive SkContext explicitly.

import type { TSchema } from "typebox";
import type { OperationCliOptions, AcquiredOperation } from "./operation.ts";
import type { OperationInterruptSource } from "./invocation.ts";
import { assertPluginConfigKeys } from "./config.ts";
export { configValueMatchesSchema } from "./config.ts";
import type { OperationConfigKey, OperationHost, Operation, OperationWorldNeed, OperationProgress } from "@spellkave/tool-contracts/operation";

export { withOperationInvocation, type OperationInterruptSource } from "./invocation.ts";
export { operationVerb, runOperationCli, projectOperationCli, type OperationCliOptions, type CliRenderOptions, type AcquiredOperation } from "./operation.ts";
export { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";

// --- Exit codes: one ladder for the core and every plugin. ---

/**
 * Shared successful-command exit status returned by CLI adapters.
 */
export const EXIT_OK = 0;
/**
 * Shared exit status for usage, configuration or infrastructure failures.
 */
export const EXIT_USAGE = 1;
/**
 * Shared exit status for a returned rejection in the selected world.
 */
export const EXIT_IN_WORLD = 2;
/** Advisory findings only (e.g. `sk lint --strict`); opt-in by contract. */
export const EXIT_LINT = 3;

/**
 * Shared command exit-status union used by CLI invocation and result adapters.
 */
export type ExitCode = typeof EXIT_OK | typeof EXIT_USAGE | typeof EXIT_IN_WORLD | typeof EXIT_LINT;

// --- What a verb receives. ---

/** One structured output record. `kind` is snake_case by convention. */
export type OutputRecord = Record<string, unknown>;

/**
 * The output sink every verb writes through. Records use readable text by default and canonical JSON under `--format json`; `hint`
 * lines are human-only; `err` goes to stderr in every format. `toon` is the
 * token-lean text form of the same record (`--format toon`).
 */
export interface OutputSink {
	record(value: OutputRecord): void;
	err(line: string): void;
	hint(line: string): void;
	/** Human-only verbatim text, without Markdown rendering or line wrapping. */
	rawHuman?(text: string): void;
	/** Human-only rejection summary, emitted before a custom projection can hide the outcome. */
	rejected?(code: string, message: string): void;
	readonly format: "human" | "jsonl" | "toon";
}

/** A world connection as the core resolves it for this invocation. */
export interface ResolvedConnection {
	readonly url: string;
	readonly db: string;
	readonly token: string | undefined;
	/** Set only when `--profile` supplied the connection. */
	readonly profile: string | undefined;
}

/** One effective configuration value and where it came from. */
export interface ConfigValue {
	readonly value: string | undefined;
	readonly source: string;
}

/** Host-owned cancellation, progress and interrupt controls for one CLI invocation. */
export interface CliInvocationPorts {
	readonly signal?: AbortSignal;
	readonly progress?: (event: OperationProgress) => void;
	readonly interrupts?: OperationInterruptSource;
	readonly exit?: (status: 130) => void;
}

/** CLI output, resolution and explicit native ports; never supplied to operation bodies. */
export interface SkContext extends CliInvocationPorts {
	readonly out: OutputSink;
	/** File/process/clock ports shared with operations. Captured runs require a signal and are awaited. */
	readonly host: OperationHost;
	/** Effective configuration keyed by its dotted name (e.g. `output.format`). */
	readonly config: Readonly<Record<string, ConfigValue>>;
	/** Resolves the connection the same way `--live` does; throws a usage error when nothing resolves. */
	resolveConnection(): ResolvedConnection;
}

/** Plugin descriptor/operation contract revision, independent of the npm package version.
 * Bump for every breaking descriptor or operation change; additive changes keep it stable.
 */
export const PLUGIN_CONTRACT_VERSION = 1;

// --- The tree. ---

/** Operation descriptor and CLI metadata; a verb has no execution/status-returning method. */
export type SkVerb<P extends TSchema = TSchema, V = unknown, W extends OperationWorldNeed = OperationWorldNeed, Client = unknown, Code extends string = string> =
	OperationCliOptions<P, V, W, Client, Code> & {
		readonly kind: "verb";
		readonly name: string;
		readonly description: string;
		readonly parameters: P;
		readonly operation: Operation<P, V, W, Client, Code>;
	};

/**
 * Named command group containing child groups/verbs and an optional default child verb.
 */
export interface SkGroup {
	readonly kind: "group";
	readonly name: string;
	readonly description: string;
	readonly children: readonly SkNode[];
	/**
	 * A child verb to run when the group is called with no command, so a bare
	 * `sk <group>` shows content instead of a usage error. Flags after the
	 * group go to that verb.
	 */
	readonly default?: string;
}

/**
 * Group or schema-parameterized verb in a plugin’s command tree.
 */
// biome-ignore lint/suspicious/noExplicitAny: a node list holds verbs of many parameter schemas
export type SkNode = SkGroup | (Omit<SkVerb<any, any, any, any, any>, "render" | "acquire"> & {
	// The tree erases heterogeneous parameters/results; constructors retain inference.
	readonly render?: (outcome: any, ctx: SkContext) => void | Promise<void>;
	readonly acquire?: (params: any, ctx: SkContext, signal: AbortSignal) => AcquiredOperation<any, any> | Promise<AcquiredOperation<any, any>>;
});

/**
 * Package-identified command tree mounted beneath the root group’s name.
 */
export interface SkPlugin {
	/** Stamped by definePlugin; absent on plugins built before version stamping. */
	readonly contractVersion?: number;
	/** Declarative plugin-owned keys; hosts validate effective values against each schema. */
	readonly configKeys?: readonly OperationConfigKey[];
	/** The package that exports this plugin; echoed in `sk plugin list` and errors. */
	readonly package: string;
	/** Mounted at `sk <root.name>`. */
	readonly root: SkGroup;
	/**
	 * Optional doc pages. `sk area <root.name>` lists them with the plugin's
	 * commands and opens one with `--page <id>`. Older hosts ignore this field.
	 */
	readonly docs?: readonly SkPluginDoc[];
}

/** One plugin doc page: Markdown body plus the metadata the area view lists. */
export interface SkPluginDoc {
	/** Unique within the plugin; lowercase letters, digits and hyphens. */
	readonly id: string;
	readonly title: string;
	/** One line on when to read it. */
	readonly summary: string;
	/** Groups pages in the area view, e.g. guide or reference. Defaults to guide. */
	readonly kind?: string;
	readonly body: string;
}

/** Construct a command descriptor from a native operation and CLI metadata. */
export function defineVerb<P extends TSchema, V, W extends OperationWorldNeed, Client, Code extends string = never>(
	verb: { readonly operation: Operation<P, V, W, Client, Code> } & NoInfer<OperationCliOptions<P, V, W, Client, Code>>,
): SkVerb<P, V, W, Client, Code> {
	return { ...verb, kind: "verb", name: verb.operation.name, description: verb.operation.description, parameters: verb.operation.parameters } as SkVerb<P, V, W, Client, Code>;
}

/**
 * Constructs a typed group node from its name, description, children and optional default
 * verb.
 */
export function defineGroup(group: Omit<SkGroup, "kind">): SkGroup {
	return { kind: "group", ...group };
}

/**
 * Export a plugin definition stamped with this SDK’s plugin contract version.
 */
export function definePlugin(plugin: Omit<SkPlugin, "contractVersion">): SkPlugin {
	return { ...plugin, contractVersion: PLUGIN_CONTRACT_VERSION };
}

// --- Validation of an imported plugin module. ---

/**
 * Reports an invalid imported plugin contract with the package name included in the
 * diagnostic.
 */
export class PluginContractError extends Error {
	constructor(packageName: string, detail: string) {
		super(`sk plugin ${packageName}: ${detail}`);
		this.name = "PluginContractError";
	}
}

const NAME = /^[a-z][a-z0-9-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkNode(packageName: string, node: unknown, path: string): void {
	if (!isRecord(node)) throw new PluginContractError(packageName, `${path}: not an object`);
	const name = node.name;
	if (typeof name !== "string" || !NAME.test(name)) {
		throw new PluginContractError(packageName, `${path}: name must match ${NAME}`);
	}
	if (typeof node.description !== "string" || node.description.length === 0) {
		throw new PluginContractError(packageName, `${path} ${name}: description is required`);
	}
	if (node.kind === "verb") {
		if ("run" in node || !isRecord(node.operation)) throw new PluginContractError(packageName,
			`${path} ${name}: exit-returning verbs are no longer supported; use operationVerb(defineOperation(...), { positionals }) instead of run.`);
		if ("context" in node) throw new PluginContractError(packageName,
			`${path} ${name}: operationVerb context was removed; supply invocation SkContext and connected acquire options.`);
		const operation = node.operation;
		if (typeof operation.run !== "function" || !isRecord(operation.parameters) || !["none", "per-call", "session"].includes(String(operation.world)))
			throw new PluginContractError(packageName, `${path} ${name}: operation must declare parameters, world and native run.`);
		if (!isRecord(node.parameters)) throw new PluginContractError(packageName, `${path} ${name}: parameters must be a schema object`);
		if (operation.world === "none" && node.acquire !== undefined) throw new PluginContractError(packageName,
			`${path} ${name}: a none operation cannot acquire a world.`);
		if (operation.world !== "none" && typeof node.acquire !== "function") throw new PluginContractError(packageName,
			`${path} ${name}: ${operation.world} operation requires acquire in operationVerb options; the host must supply its world grant and cleanup.`);
		return;
	}
	if (node.kind !== "group") {
		throw new PluginContractError(packageName, `${path} ${name}: kind must be "group" or "verb"`);
	}
	if (!Array.isArray(node.children)) {
		throw new PluginContractError(packageName, `${path} ${name}: children must be an array`);
	}
	const seen = new Set<string>();
	for (const child of node.children) {
		checkNode(packageName, child, `${path} ${name}`);
		const childName = (child as { name: string }).name;
		if (seen.has(childName)) {
			throw new PluginContractError(packageName, `${path} ${name}: duplicate child ${childName}`);
		}
		seen.add(childName);
	}
	if (node.default !== undefined) {
		const target = (node.children as { name: string; kind: string }[]).find(
			(child) => child.name === node.default,
		);
		if (target?.kind !== "verb") {
			throw new PluginContractError(
				packageName,
				`${path} ${name}: default ${JSON.stringify(node.default)} must name a child verb`,
			);
		}
	}
}

function checkDocs(packageName: string, docs: unknown): void {
	if (docs === undefined) return;
	if (!Array.isArray(docs)) throw new PluginContractError(packageName, "docs must be an array");
	const seen = new Set<string>();
	for (const doc of docs) {
		if (!isRecord(doc)) throw new PluginContractError(packageName, "docs: every page must be an object");
		const id = doc.id;
		if (typeof id !== "string" || !NAME.test(id)) throw new PluginContractError(packageName, `docs: id must match ${NAME}`);
		if (seen.has(id)) throw new PluginContractError(packageName, `docs: duplicate id ${id}`);
		seen.add(id);
		for (const field of ["title", "summary", "body"] as const) {
			if (typeof doc[field] !== "string" || (doc[field] as string).trim().length === 0) {
				throw new PluginContractError(packageName, `docs ${id}: ${field} is required`);
			}
		}
		if (doc.kind !== undefined && (typeof doc.kind !== "string" || !NAME.test(doc.kind))) {
			throw new PluginContractError(packageName, `docs ${id}: kind must match ${NAME}`);
		}
	}
}

/**
 * Validate an imported module against the contract. Accepts the module
 * namespace (reads `default`) or the plugin value itself.
 */
export function validatePlugin(packageName: string, imported: unknown): SkPlugin {
	const candidate = isRecord(imported) && "default" in imported ? imported.default : imported;
	if (!isRecord(candidate) || !("root" in candidate)) {
		throw new PluginContractError(packageName, "default export is not a plugin object");
	}
	if (candidate.package !== packageName) {
		throw new PluginContractError(
			packageName,
			`plugin declares package ${JSON.stringify(candidate.package)}, expected ${JSON.stringify(packageName)}`,
		);
	}
	try { assertPluginConfigKeys(candidate.configKeys); }
	catch (error) { throw new PluginContractError(packageName, error instanceof Error ? error.message : String(error)); }
	checkNode(packageName, candidate.root, "root");
	checkDocs(packageName, candidate.docs);
	if ((candidate.root as { kind: unknown }).kind !== "group") {
		throw new PluginContractError(packageName, "root must be a group");
	}
	return candidate as unknown as SkPlugin;
}

/** Every verb under `node`, with its path from the mount point. */
export function verbPaths(node: SkNode, prefix: readonly string[] = []): string[][] {
	const path = [...prefix, node.name];
	if (node.kind === "verb") return [path];
	return node.children.flatMap((child) => verbPaths(child, path));
}
