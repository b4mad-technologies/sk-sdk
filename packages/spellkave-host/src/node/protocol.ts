// JSONL wire protocol over the session daemon's unix socket (#1990 decision
// 3): one generic `invoke` frame plus a tiny control plane. No tool names
// appear anywhere in this file — the registry decided the shape
// (`defineTool` + typebox schema + JSON args -> transport-neutral result), so the
// wire protocol only needs to pass a tool NAME through, never enumerate one.
//
//   -> {"id":1,"op":"invoke","tool":"<name>","args":{...}}
//   <- {"id":1,"ok":true,"result":{...}}
//   <- {"id":1,"ok":false,"error":{"message":"...","code":"..."}}
//   <- {"id":1,"ok":true,"result":{...},"pushes":[...]}
//
// Control ops: `hello` (protocol version + binding echo), `status` (binding,
// uptime, subscribed, and — #2003 — the active `observability` mode/artifact
// path), `shutdown` (clean close), `drain_pushes` (sk-0m4.22: drain the
// daemon's ONE WorldEventBuilder without running a PLAYER tool). Each
// request/response is framed as one JSON object per line (JSONL, ADR-0002's
// own wire convention).
//
// `pushes` is ADDITIVE (sk-0m4.22): pending WorldEvents piggyback on every
// response so a PLAYER driving the world through `sk` sees incoming hits,
// damage dealt, XP, and turn transitions without a protocol-version bump or
// unsolicited daemon→client frames. Existing consumers that ignore unknown
// fields keep working. Omitted (not `[]`) when the daemon has no feed — the
// fake-registry test seam — so those tests stay byte-stable.

import {
	normalizeWorldActorCausalContext,
	type WorldActorCausalContext,
} from "@spellkave/agent-observability";

/**
 * Protocol number returned by the daemon hello operation.
 */
export const PROTOCOL_VERSION = 1;

/**
 * A named tool invocation and its arguments, with optional causal metadata outside the tool
 * arguments.
 */
export interface InvokeRequest {
	id: number;
	op: "invoke";
	tool: string;
	args: unknown;
	/** Optional non-secret observability context beside (never inside) tool args. */
	causal_context?: WorldActorCausalContext;
	/** Opt-in streaming and socket-scoped execution cancellation. */
	progress?: boolean;
	cancellable?: boolean;
}

/** Progress frames appear only on invokes that explicitly request them. */
export interface SessionProgressFrame {
	id: number;
	type: "progress";
	progress: number;
	message: string;
}
/** Recognize a numbered advisory frame before validating the terminal response. */
export function isSessionProgressFrame(value: unknown): value is SessionProgressFrame {
	if (typeof value !== "object" || value === null) return false;
	const v = value as Record<string, unknown>;
	return v.type === "progress" && Number.isSafeInteger(v.id) && Number.isSafeInteger(v.progress) && Number(v.progress) > 0 && typeof v.message === "string";
}

/**
 * Requests the daemon protocol number and routing binding.
 */
export interface HelloRequest {
	id: number;
	op: "hello";
}

/**
 * Requests daemon uptime, subscription state and observability configuration.
 */
export interface StatusRequest {
	id: number;
	op: "status";
}

/**
 * Requests daemon shutdown after its acknowledgement is sent.
 */
export interface ShutdownRequest {
	id: number;
	op: "shutdown";
}

/**
 * Drains pending world events into the response without invoking a tool.
 */
export interface DrainPushesRequest {
	id: number;
	op: "drain_pushes";
}

/**
 * Requests names of the tools currently offered by the daemon.
 */
export interface ListToolsRequest {
	id: number;
	op: "list_tools";
}

/**
 * Supported daemon control and tool-invocation frames, correlated by numeric request
 * identifier.
 */
export type Request =
	| ListToolsRequest
	| InvokeRequest
	| HelloRequest
	| StatusRequest
	| ShutdownRequest
	| DrainPushesRequest;

/**
 * sk-uglp: an out-of-band session-lifecycle notice a gateway attaches to the
 * next response after something happened to the WORLD SESSION itself (not to
 * the world): today only `world_reset` — the session daemon behind this
 * caller died (world connection lost after a wipe/redeploy) and a fresh one
 * was attached. Additive, same discipline as `pushes`; clients that ignore
 * unknown fields keep working.
 */
export interface SessionNotice {
	kind: "world_reset";
	text: string;
}

/**
 * Successful response carrying a result and optional pending world events or lifecycle
 * notices.
 */
export interface OkResponse<R = unknown> {
	id: number;
	ok: true;
	result: R;
	/** Pending WorldEvents drained from the daemon's one session-lifetime
	 * builder (sk-0m4.22). Omitted when the daemon has no feed, or when the
	 * drain produced nothing. Never an empty array. */
	pushes?: readonly unknown[];
	/** sk-uglp: see {@link SessionNotice}. Omitted when there is nothing to say. */
	notices?: readonly SessionNotice[];
}

/**
 * Application error message and optional machine-readable code sent in a daemon error frame.
 */
export interface ErrorDetail {
	message: string;
	code?: string;
}

/**
 * Failed response retaining the request identifier and any attached world events or lifecycle
 * notices.
 */
export interface ErrResponse {
	id: number;
	ok: false;
	error: ErrorDetail;
	/** Same piggyback as {@link OkResponse.pushes} — a tool_error must not
	 * swallow events that accumulated before the throw. */
	pushes?: readonly unknown[];
	/** sk-uglp: see {@link SessionNotice}. */
	notices?: readonly SessionNotice[];
}

/**
 * A successful result or application error frame for one daemon request.
 */
export type Response<R = unknown> = OkResponse<R> | ErrResponse;

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasNumericId(
	value: Record<string, unknown>,
): value is Record<string, unknown> & { id: number } {
	return typeof value.id === "number" && Number.isFinite(value.id);
}

/** Type guard for a well-formed request frame. Rejects anything the codec can't safely dispatch. */
export function isRequest(value: unknown): value is Request {
	if (!isPlainObject(value) || !hasNumericId(value)) return false;
	switch (value.op) {
		case "list_tools":
		case "hello":
		case "status":
		case "shutdown":
		case "drain_pushes":
			return true;
		case "invoke":
			return (
				typeof value.tool === "string" &&
				value.tool.length > 0 &&
				"args" in value &&
				(value.progress === undefined || typeof value.progress === "boolean") &&
				(value.cancellable === undefined || typeof value.cancellable === "boolean") &&
				(value.causal_context === undefined ||
					normalizeWorldActorCausalContext(value.causal_context) !== undefined)
			);
		default:
			return false;
	}
}

/** Best-effort id extraction from a frame that failed {@link isRequest} — for error replies. */
export function requestId(value: unknown): number | undefined {
	if (isPlainObject(value) && typeof value.id === "number" && Number.isFinite(value.id)) {
		return value.id;
	}
	return undefined;
}

/**
 * Checks the success envelope: an object with a finite numeric id, `ok: true` and a result
 * property. Does not validate the result payload.
 */
export function isOkResponse(value: unknown): value is OkResponse {
	return isPlainObject(value) && hasNumericId(value) && value.ok === true && "result" in value;
}

/**
 * Checks the failure envelope and error message. Optional codes, notices and pushes are not
 * validated by this guard.
 */
export function isErrResponse(value: unknown): value is ErrResponse {
	if (!isPlainObject(value) || !hasNumericId(value) || value.ok !== false) return false;
	const error = value.error;
	return isPlainObject(error) && typeof error.message === "string";
}

/**
 * Accepts either the success or failure response envelope; payload validation remains the
 * caller’s responsibility.
 */
export function isResponse(value: unknown): value is Response {
	return isOkResponse(value) || isErrResponse(value);
}

/** Encode one frame as a newline-terminated JSON line — the unit this codec writes to the socket. */
export function encodeFrame(value: unknown): string {
	return `${JSON.stringify(value)}\n`;
}

/**
 * Incremental JSONL decoder: feed raw socket chunks in, get back the frames
 * (parsed, but NOT yet validated as `Request`/`Response` — callers apply the
 * type guards above) that completed since the last call. Blank lines are
 * skipped rather than erroring, matching ADR-0002's JSONL convention
 * elsewhere in the repo.
 */
export class JsonlFrameDecoder {
	private buffer = "";

	push(chunk: string): unknown[] {
		this.buffer += chunk;
		const frames: unknown[] = [];
		let newlineIndex = this.buffer.indexOf("\n");
		while (newlineIndex !== -1) {
			const line = this.buffer.slice(0, newlineIndex).trim();
			this.buffer = this.buffer.slice(newlineIndex + 1);
			if (line.length > 0) frames.push(JSON.parse(line));
			newlineIndex = this.buffer.indexOf("\n");
		}
		return frames;
	}
}
