export interface DocsSite {
  id: string;
  label: string;
  url: string;
  public: boolean;
}
export declare const sites: DocsSite[];
export declare function visibleSites(isPublic: boolean, inventory?: DocsSite[]): DocsSite[];
