type GitRead = (root: string, args: string[]) => string | undefined;
/** The commits that changed one page under Git's merge simplification, newest first (topological); undefined when Git cannot say. */
export function sourceCommits(root: string, path: string, options?: { rev?: string; read?: GitRead }): { id: string; date: string }[] | undefined;
/** One page's source commit time in UTC, shared by the SDK corpus and the page-history check. */
export function sourceDate(root: string, path: string, read?: GitRead): string | undefined;
