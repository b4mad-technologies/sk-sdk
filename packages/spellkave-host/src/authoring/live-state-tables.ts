/**
 * Tables the live state readers of `live-author-target.ts` read. Author
 * connections subscribe them, so a reader never answers from an empty cache.
 * Kept free of imports: browser-bundled connection code imports this list.
 */
export const LIVE_STATE_READER_TABLES = ["autonomy_job", "spatial_environment_state"] as const;
