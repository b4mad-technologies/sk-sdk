// The session daemon (CLI connected mode and the MCP daemon dispatch through it)
// hands its caller AUTHOR tools the shared local findings recorder, resolved from
// the daemon's own environment. Offline: the session open and the caller roster
// are fakes; the daemon socket lives in a temp directory.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createCallerSessionOperationTools } from "../../authoring/caller-tools";
import { openSession } from "../../session.ts";
import { readAuthorFindings } from "../author-findings.ts";
import { startDaemon } from "../daemon.ts";

vi.mock("../../session.ts", () => ({ openSession: vi.fn() }));
vi.mock("../../authoring/caller-tools", () => ({ createCallerSessionOperationTools: vi.fn() }));
vi.mock("@spellkave/world-client", async (original) => ({
	...await original<typeof import("@spellkave/world-client")>(),
	liveReducerPorts: () => ({}),
	snapshotDb: () => ({}),
}));

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "skd-"));
});
afterEach(() => {
	rmSync(home, { recursive: true, force: true });
});

it("records a finding from the daemon's caller tools in the daemon's state directory", async () => {
	const env = { SPELLKAVE_HOME: home, SPELLKAVE_RUN_EVENTS: "off", XDG_RUNTIME_DIR: home };
	vi.mocked(openSession).mockResolvedValue({
		session: { conn: {}, worldEvents: { build: () => [] }, estimator: {} },
		actorId: "1",
		onUpdate: () => () => {},
		close: vi.fn(async () => {}),
	} as never);
	vi.mocked(createCallerSessionOperationTools).mockReturnValue({ tools: () => [], close: vi.fn() });
	const handle = await startDaemon({
		binding: { url: "http://127.0.0.1:1", db: "offline", identity: "test", actorId: "1" } as never,
		socketPath: join(home, "d.sock"),
		env,
	});
	try {
		const onFinding = vi.mocked(createCallerSessionOperationTools).mock.calls[0]![4];
		expect(onFinding?.({ kind: "inexpressible", reason: "no row kind" })).toMatchObject({ recorded: true });
		const read = readAuthorFindings({ env });
		expect(read.gap_reports).toBe(1);
		expect(read.findings[0]?.data).toMatchObject({ surface: "session-daemon", reason: "no row kind" });
	} finally {
		await handle.close("shutdown");
	}
});
