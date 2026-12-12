import type { DefaultTheme } from "vitepress";

export interface BuildInfo {
  revision: string;
  dateTime: string;
  dateLabel: string;
}
export type GitReader = (root: string, args: string[]) => string;
export declare function readGit(root: string, args: string[]): string;
export declare function buildInfo(root: string, env?: Record<string, string | undefined>, now?: Date, git?: GitReader): BuildInfo;

export type Quality = "tested" | "origin" | "unverified" | "historical" | "planned" | "undeclared";
export interface PageMetadata {
  group: string;
  title: string;
  summary: string;
  kind: string;
  audience: string[];
  quality: Exclude<Quality, "undeclared">;
  tags: string[];
  generated: boolean;
  updated: string | null;
}
export interface CorpusPage extends Omit<PageMetadata, "quality"> {
  path: string;
  source: string;
  raw: string;
  quality: Quality;
  sha256: string;
}
export interface Corpus {
  site: string;
  repository: string;
  revision: string;
  built: string;
  pages: CorpusPage[];
}
/** A generated Markdown source supplied as bytes instead of a repository file. */
export interface ExtraPage {
  source: string;
  content: string | Uint8Array;
  path?: string;
  metadata?: Partial<PageMetadata>;
}
export interface CorpusOptions {
  root: string;
  site: string;
  repository: string;
  build?: BuildInfo;
  additional?: string[];
  extraPages?: ExtraPage[];
  metadata?: Record<string, Partial<PageMetadata>>;
  route?: (source: string) => string;
}
export declare function trackedPages(root: string, additional?: string[]): string[];
export declare function createCorpus(options: CorpusOptions): Corpus;
export declare function writeCorpus(options: { root: string; outDir: string; corpus: Corpus; extraPages?: ExtraPage[] }): void;
export interface PageCounts {
  "By group": Record<string, number>;
  "By quality": Partial<Record<Quality, number>>;
  "Hand-written": number;
  Generated: number;
  Undeclared: string[];
}
export declare function pageCounts(pages: CorpusPage[]): PageCounts;

export type StatusData = string | Record<string, unknown>;
export interface CheckResult {
  Revision: string;
  Result: string;
  [detail: string]: unknown;
}
export interface StatusOptions {
  build: BuildInfo;
  corpus?: Corpus;
  branch?: string;
  release?: StatusData;
  units?: StatusData;
  tests?: StatusData;
  checks?: CheckResult | string;
  beads?: StatusData;
  isPublic?: boolean;
}
export declare function renderStatus(options: StatusOptions): string;
/** Render the same Status facts as the HTML view using plain Markdown. */
export declare function renderStatusMarkdown(options: StatusOptions): string;
export declare function transformHtml(html: string, id: string, context: { page: string; content: string }): string | undefined;
export interface DocsOptions {
  root: string;
  site: string;
  name: string;
  isPublic: boolean;
  repository: string;
  build?: BuildInfo;
  status?: Omit<StatusOptions, "build" | "isPublic">;
  sites?: import("./sites.js").DocsSite[];
  sidebar?: DefaultTheme.Sidebar;
}
export interface DocsConfig {
  corpus: Corpus;
  buildEnd(context: { outDir: string }): void;
  title: string;
  transformHtml: typeof transformHtml;
  transformPageData(page: { relativePath: string; filePath?: string; frontmatter: Record<string, unknown> }): void;
  vite: { ssr: { noExternal: string[] } };
  themeConfig: {
    docsSites: { currentId: string; sites: import("./sites.js").DocsSite[] };
    docsRepository: string;
    buildInfo: BuildInfo;
    nav: { text: string; link: string }[];
    sidebar?: DefaultTheme.Sidebar;
  };
}
export declare function docsConfig(options: DocsOptions): DocsConfig;
