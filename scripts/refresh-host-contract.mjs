import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Read committed public schema bytes only; never export host recordings or scripts.
export const sourcePath = 'crates/spellkave-npc-host/contract/brain-v2.schema.json';
export const destination = new URL('../packages/spellkave-tool-contracts/contracts/', import.meta.url);
export function refreshHostContract(checkout, ref = 'origin/main') {
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args]);
  const commit = git('rev-parse', `${ref}^{commit}`).toString().trim();
  const bytes = git('show', `${commit}:${sourcePath}`);
  JSON.parse(bytes.toString());
  const pin = { repository: 'https://github.com/b4mad-technologies/sk-npc-host',
    commit, path: sourcePath, sha256: createHash('sha256').update(bytes).digest('hex') };
  mkdirSync(destination, { recursive: true });
  writeFileSync(new URL('brain-v2.schema.json', destination), bytes);
  writeFileSync(new URL('brain-v2.pin.json', destination), JSON.stringify(pin, null, 2) + '\n');
  return pin;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/refresh-host-contract.mjs <local-host-checkout> [git-ref=origin/main]');
  console.log(refreshHostContract(process.argv[2], process.argv[3]));
}
