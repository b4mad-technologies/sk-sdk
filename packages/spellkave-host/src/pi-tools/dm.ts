import { installPiExtension, type SpellkavePiApi } from "./extension.ts";

/** Pi entry point exposing AUTHOR tools, with explicit loopback publisher opt-in. */
export default function dm(pi: SpellkavePiApi) { installPiExtension(pi, "AUTHOR"); }
