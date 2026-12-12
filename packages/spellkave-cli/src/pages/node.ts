import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, lstat, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { resolveSkConfigPaths } from "../config.ts";
import { PagesError, safePath, type PagesIO } from "./operations.ts";

async function readOpened(handle: FileHandle, limit: number): Promise<Uint8Array> {
	const bytes = Buffer.alloc(limit + 1);
	let size = 0;
	while (size < bytes.length) {
		const { bytesRead } = await handle.read(bytes, size, bytes.length - size, size);
		if (!bytesRead) break;
		size += bytesRead;
	}
	if (size > limit) throw new PagesError("limit", "Pages file exceeds its byte limit.", { bytesRead: size });
	return bytes.subarray(0, size);
}
function within(base: string, file: string): boolean {
	const rel = relative(base, file);
	return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}
async function checkoutFile(root: string, path: string, limit: number): Promise<Uint8Array> {
	const base = await realpath(root), candidate = resolve(base, safePath(path)), file = await realpath(candidate);
	if (!within(base, file)) throw new PagesError("refused", "Pages file escapes the checkout directory.");
	const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const stat = await handle.stat();
		// Check the original path again after opening: directory symlinks may have changed.
		const resolved = await realpath(candidate), current = await lstat(resolved);
		if (!within(base, resolved) || resolved !== file || stat.dev !== current.dev || stat.ino !== current.ino) throw new PagesError("refused", "Pages checkout path changed while opening the file.");
		if (!stat.isFile() || stat.size > limit) throw new PagesError("limit", "Pages file exceeds its byte limit or is not a regular file.", { bytesRead: 0 });
		return await readOpened(handle, limit);
	} finally { await handle.close(); }
}
/** Redirects are manual so service-token headers never leave the configured origin. */
export function createNodePagesIO(fetcher: typeof fetch = globalThis.fetch): PagesIO {
	return {
		configuredPath(value, source, host) {
			if (isAbsolute(value)) return value;
			const paths = resolveSkConfigPaths(host.cwd, host.env);
			return resolve(source === "global" ? dirname(paths.global) : source === "project" ? dirname(paths.project) : host.cwd, value);
		},
		async read(root, path, limit, signal) {
			signal.throwIfAborted();
			try {
				return await checkoutFile(root, path, limit);
			} catch (error) {
				if (error instanceof PagesError) throw error;
				throw new PagesError("unreachable", "Cannot read pages built output; configure the directory containing corpus.json and raw/.");
			}
		},
		async fetch(url, headers, limit, signal) {
			const response = await fetcher(url, { headers, redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
			const contentType = response.headers.get("content-type") ?? "";
			if (response.status !== 200 || /text\/html/i.test(contentType)) {
				await response.body?.cancel();
				return { status: response.status, contentType, bytes: new Uint8Array() };
			}
			const declared = Number(response.headers.get("content-length"));
			if (declared > limit) { await response.body?.cancel(); throw new PagesError("limit", "Pages response exceeds its byte limit.", { bytesRead: 0 }); }
			const reader = response.body?.getReader(), chunks: Uint8Array[] = [];
			let size = 0;
			try {
				if (reader) for (;;) {
					const chunk = await reader.read();
					if (chunk.done) break;
					size += chunk.value.byteLength;
					if (size > limit) throw new PagesError("limit", "Pages response exceeds its byte limit.", { bytesRead: size });
					chunks.push(chunk.value);
				}
			} finally { await reader?.cancel(); }
			return { status: response.status, contentType, bytes: Buffer.concat(chunks, size) };
		},
		async token(file) {
			try {
				// Check permissions on the opened descriptor; never follow a token symlink.
				const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
				try {
					const stat = await handle.stat();
					if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > 16_384 || (process.getuid && stat.uid !== process.getuid())) throw new Error("private file required");
					const data: unknown = JSON.parse(new TextDecoder().decode(await readOpened(handle, 16_384)));
					if (!data || typeof data !== "object" || !("client_id" in data) || !("client_secret" in data) || typeof data.client_id !== "string" || typeof data.client_secret !== "string" || !data.client_id || !data.client_secret || /[\r\n]/.test(data.client_id + data.client_secret)) throw new Error("invalid token");
					return { client_id: data.client_id, client_secret: data.client_secret };
				} finally { await handle.close(); }
			} catch { throw new PagesError("refused", "Access service token refused: use an owner-readable private JSON file (0600), owned by the current user, with client_id and client_secret."); }
		},
		sha256: bytes => createHash("sha256").update(bytes).digest("hex"),
	};
}
