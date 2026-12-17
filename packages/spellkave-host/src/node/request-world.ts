import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { Check } from "typebox/value";
import { OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";
import { resolveCredentialAsync } from "@spellkave/world-client/node";
import { HOSTED_OIDC_LOGIN } from "@spellkave/world-client/oidc";
import { listenerSocket, provisionPath, provisionResponse, requestId, requestLimit, type ProvisionRequest, type ProvisionResponse } from "./provision-wire.ts";
import type { WorldManagementServices } from "../world-operations.ts";

function post(body: ProvisionRequest, bearer: string, signal: AbortSignal): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const req = request({ socketPath: listenerSocket, method: "POST", path: provisionPath, agent: false,
			signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
			headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json" } }, res => {
			let text = "";
			res.on("error", reject);
			res.on("data", chunk => {
				text += chunk;
				if (text.length > requestLimit) res.destroy(new Error());
			});
			res.on("end", () => {
				try { if (res.statusCode !== 200) throw new Error(); resolve(JSON.parse(text)); }
				catch { reject(new Error()); }
			});
		});
		req.on("error", reject);
		req.end(JSON.stringify(body));
	});
}

/** One durable intent per login for this single-world pilot, including after a lost reply. */
export async function requestWorld(host: OperationHost, login: ReturnType<WorldManagementServices["login"]>,
	signal: AbortSignal, send = post, credential = resolveCredentialAsync): Promise<ProvisionResponse> {
	const ref = login?.identity.credential;
	if (!login || ref?.kind !== "file" || login.login.issuer !== HOSTED_OIDC_LOGIN.issuer ||
		login.login.client_id !== HOSTED_OIDC_LOGIN.client_id || login.login.audience !== HOSTED_OIDC_LOGIN.resource)
		throw new OperationError("configuration", "Use sk login with the hosted developer account.");
	try {
		const file = ref.path + ".test-world-request";
		if (!host.exists(file)) host.writeFile(file, randomBytes(16).toString("hex"), { exclusive: true, mode: 0o600 });
		const id = host.readFile(file);
		if (!Check(requestId, id)) throw new Error();
		const bearer = await credential(ref, { env: host.env });
		signal.throwIfAborted();
		const reply = await send({ target: "test", requestId: id }, bearer, signal);
		if (Check(provisionResponse, reply) && ("error" in reply || reply.requestId === id)) return reply;
	} catch { /* Do not project transport, file or credential diagnostics. */ }
	if (signal.aborted) throw new OperationError("aborted", "Cancelled. Retry with the same login.");
	throw new OperationError("connection", "Cannot confirm creation. Retry with the same login and profile.");
}
