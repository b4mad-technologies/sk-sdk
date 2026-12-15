/** Run the same isolated offline fixture against workspace or installed packages. */
export function checkQueryCoverage(consumer: string, options?: { workspace?: boolean; scenario?: "all" | "availability" | "owner" | "publisher" | "player" | "tags" | "quantities" }): void;
