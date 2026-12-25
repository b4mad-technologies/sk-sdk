/** One page's source commit time in UTC, shared by the SDK corpus and the page-history check. */
export function sourceDate(root: string, path: string, read?: (root: string, args: string[]) => string | undefined): string | undefined;
