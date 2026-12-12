/** Private synchronous-resolver bridge. Signals affect this worker, never its importing host. */
import { refreshOidcCredential } from "./oidc.ts";
const controller = new AbortController();
let terminated = false;
const terminate = () => { terminated = true; controller.abort(); };
process.once("SIGTERM", terminate);
try { await refreshOidcCredential(process.argv[2]!, controller.signal); }
catch { process.exitCode = terminated ? 143 : 1; }
finally { process.removeListener("SIGTERM", terminate); }
if (terminated) process.exit(143);
