import { evaluate_dsl_expression_json } from "@spellkave/validate-wasm";

/**
 * Expression family selected for isolated predicate, integer or text evaluation.
 */
export type DslExpressionKind = "predicate" | "int" | "text";

/**
 * Tagged boolean, integer or text result decoded from the evaluator’s JSON response.
 */
export type EvaluationValue =
	| { type: "Bool"; value: boolean }
	| { type: "Int"; value: number }
	| { type: "Text"; value: string };

/**
 * Evaluator draw evidence identifying its source, draw index and sampled value.
 */
export interface StochasticDraw {
	source_id: string;
	draw_index: number;
	value: number;
}

/**
 * Subject and slot bound in one evaluation trace scope.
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
 * Roll-table trace entry with its identifier and whether the evaluator kept it.
 */
export interface RollTableSelection {
	entry_id: string;
	kept: boolean;
}

/**
 * Evaluation node trace with operator/depth/span, scope bindings, optional value/error and
 * roll-table selections.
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
 * Structured evaluator refusal with optional subject, field, draw, budget and parse-diagnostic
 * evidence.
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
 * Decoded evaluator report with optional result value, draws, trace, error and structured
 * rejection.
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
 * Expression family/text with optional facts, supplied dice and manifest context. Facts and
 * dice may already be serialized JSON.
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
 * Serializes supplied facts/dice when necessary, invokes the installed validator’s expression
 * evaluator and decodes its result. It opens no world connection.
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
