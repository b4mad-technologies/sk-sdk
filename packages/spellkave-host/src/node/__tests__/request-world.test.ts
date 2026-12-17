import { expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { HOSTED_OIDC_LOGIN } from "@spellkave/world-client/oidc";
import { requestWorld } from "../request-world.ts";
import { Check } from "typebox/value";
import { provisionRequest, type ProvisionRequest } from "../provision-wire.ts";

const login = { url: HOSTED_OIDC_LOGIN.resource, login: { ...HOSTED_OIDC_LOGIN, audience: HOSTED_OIDC_LOGIN.resource },
	identity: { credential: { kind: "file" as const, path: "/memory/login" } } };
const credential = async () => "mock";
const signal = new AbortController().signal;
it("persists one request before I/O, retries without leaking credentials and rejects mismatched replies", async () => {
	const host = createMemoryOperationHost();
	const calls: ProvisionRequest[] = [];
	const send = async (input: ProvisionRequest) => {
		calls.push(input);
		expect(Check(provisionRequest, input)).toBe(true);
		expect(host.files.get("/memory/login.test-world-request")).toBe(input.requestId);
		if (calls.length === 1) throw new Error("private diagnostic");
		return { ...input, database: "dev-w0123456789abcd-1", identity: "b".repeat(64), url: "http://127.0.0.1:3000" };
	};
	await expect(requestWorld(host, login, signal, send, credential)).rejects.toThrow("Cannot confirm");
	const result = await requestWorld(host, login, signal, send, credential);
	expect(result).toMatchObject({ database: "dev-w0123456789abcd-1" });
	expect(calls[0]).toEqual(calls[1]);
	for (const patch of [{ requestId: "c".repeat(32) }, { owner: "another" }, { url: "https://other.invalid" }, { error: "unexpected" }])
		await expect(requestWorld(host, login, signal, async () => ({ ...result, ...patch }), credential)).rejects.toThrow("Cannot confirm");
});
it("fails before transport without a matching hosted login", async () => {
	const send = vi.fn();
	await expect(requestWorld(createMemoryOperationHost(), undefined, signal, send, credential)).rejects.toThrow("sk login");
	expect(send).not.toHaveBeenCalled();
});
