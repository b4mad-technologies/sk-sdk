/** Private synchronous-resolver bridge. Tokens stay in the managed file, never IPC output. */
import { refreshOidcCredential } from "./oidc.ts";
try { await refreshOidcCredential(process.argv[2]!); }
catch { process.exitCode = 1; }
