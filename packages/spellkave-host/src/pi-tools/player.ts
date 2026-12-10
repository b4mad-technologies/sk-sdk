import { installPiExtension, type SpellkavePiApi } from "./extension.ts";

/** Pi entry point exposing only this caller's PLAYER roster. */
export default function player(pi: SpellkavePiApi) { installPiExtension(pi, "PLAYER"); }
