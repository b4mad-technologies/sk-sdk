import type { DocsSite } from "./sites.js";

/** Inputs for a complete static documentation index. */
export interface IndexPageOptions {
  sites: DocsSite[];
  variant: "public" | "all";
  build: { revision: string; dateTime: string; dateLabel: string };
}
/** Render HTML and CSS assets after audience filtering. */
export declare function renderIndexPage(options: IndexPageOptions): Record<string, string>;
/** Write the rendered assets to a dedicated directory. */
export declare function writeIndexPage(directory: string, options: IndexPageOptions): void;
/** Throw if any file or path contains a private site identifier, label or hostname. */
export declare function checkPublicIndex(directory: string, sites: DocsSite[]): void;
