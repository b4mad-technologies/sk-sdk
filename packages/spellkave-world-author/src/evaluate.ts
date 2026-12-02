import { evaluate_dsl_expression_json } from "@spellkave/validate-wasm";

/**
 * Selects the entry point used to parse the expression and determines whether it is
 * evaluated as a predicate, integer, or text.
 */
export type DslExpressionKind = "predicate" | "int" | "text";

/**
 * Carries a successful DSL value with its type tag, which distinguishes booleans,
 * integers, and text.
 */
export type EvaluationValue =
	| { type: "Bool"; value: boolean }
	| { type: "Int"; value: number }
	| { type: "Text"; value: string };

/**
 * Records the random source, draw index, and resulting value produced by evaluation.
 */
export interface StochasticDraw {
	source_id: string;
	draw_index: number;
	value: number;
}

/**
 * Associates a subject in the evaluation trace with the slot used to resolve it.
 */
export interface TraceScopeEntry {
	subject: SubjectRef;
	slot: string;
}

/** JSON shape emitted by Rust's externally-tagged `SubjectRef` enum. */
export type SubjectRef =
	| "Actor"
	| "ActorWieldedItem"
	| "Target"
	| "Location"
	| "Session"
	| "World"
	| { Binding: { name: string } }
	| { Event: "Kind" | { Detail: { field_id: string } } }
	| { ActorEquippedItem: { slot_id: string } };

/**
 * Records a selected roll-table entry and whether that entry was kept when computing the
 * result.
 */
export interface RollTableSelection {
	entry_id: string;
	kept: boolean;
}

/**
 * Reports one evaluated DSL node, its source span and scope, and any value or error
 * observed there.
 */
export interface TraceEntry {
	node_id: number;
	operator: string | null;
	depth: number;
	span: { start: number; end: number } | null;
	scope: TraceScopeEntry[];
	value: EvaluationValue | null;
	error: string | null;
	table_entries: RollTableSelection[] | null;
}

/**
 * Explains why evaluation was rejected, with optional parser diagnostics or contextual
 * fields for the particular rejection.
 */
export interface EvaluationRejection {
	kind: string;
	message: string;
	subject?: string;
	field_id?: string;
	pool?: string;
	draw_number?: number;
	bound?: string;
	budget?: number;
	macro_id?: string;
	operator?: string;
	diagnostics?: Array<{
		code: string;
		message: string;
		start: number;
		end: number;
	}>;
}

/**
 * Carries the evaluator's success flag with any computed value, draws, and trace, or an
 * error and structured rejection where available.
 */
export interface EvaluationResult {
	ok: boolean;
	value?: EvaluationValue;
	draws?: StochasticDraw[];
	trace?: TraceEntry[];
	error?: string;
	rejection?: EvaluationRejection;
}

/**
 * Supplies the DSL text and expected value kind. Facts and dice can be supplied as typed
 * inputs or already serialized JSON.
 */
export interface EvaluateDslExpressionOptions {
	expression: string;
	kind: DslExpressionKind;
	facts?: Record<string, unknown> | string;
	dice?: readonly number[] | string;
	manifestToml?: string | null;
}

export { evaluate_dsl_expression_json };

/**
 * Evaluates a DSL expression against supplied facts, dice, and optional manifest context.
 * Returns the parsed value and trace or a rejection reported by the evaluator.
 */
export function evaluateDslExpression(options: EvaluateDslExpressionOptions): EvaluationResult {
	const factsJson =
		typeof options.facts === "string" ? options.facts : JSON.stringify(options.facts ?? {});
	const diceJson =
		typeof options.dice === "string" ? options.dice : JSON.stringify(options.dice ?? []);
	const raw = evaluate_dsl_expression_json(
		options.expression,
		options.kind,
		factsJson,
		diceJson,
		options.manifestToml ?? undefined,
	);
	return JSON.parse(raw) as EvaluationResult;
}
