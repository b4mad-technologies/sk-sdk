import { applySeedRoots, flattenSeedRoot } from "./seed.ts";
import type { SeedServices } from "./seed-operations.ts";
export const nodeSeedServices: SeedServices = { flatten: root => flattenSeedRoot(root), apply: applySeedRoots };
