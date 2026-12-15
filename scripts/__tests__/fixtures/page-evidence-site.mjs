import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPageEvidenceBridge } from '../../lib/docs-page-evidence-inventory.mjs';
import { revisionSnapshot } from '../../lib/docs-generated-evidence.mjs';

export const checkout = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(import.meta.url);
const vitepressPackage = require.resolve('vitepress/package.json');
const vitepressRequire = createRequire(vitepressPackage);
export const hash = value => createHash('sha256').update(value).digest('hex');
export function fixtureSite(temporaryRoot = tmpdir()) {
  // Vite resolves config files physically. Use the same root for Git, corpus
  // sources and the CLI even when the OS temporary directory is a symlink.
  const root = realpathSync(mkdtempSync(join(temporaryRoot, 'sdk-evidence-site-')));
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' },
  }).trim();
  const write = (source, value) => writeFileSync(join(root, source), value);
  mkdirSync(join(root, '.vitepress/theme'), { recursive: true });
  mkdirSync(join(root, 'docs'));
  write('.gitignore', 'node_modules\n.vitepress/cache\n.vitepress/dist\n.vitepress/config.mjs.timestamp-*.mjs\n');
  write('package.json', JSON.stringify({ type: 'module', version: '0.7.1' }));
  // Use VitePress's declared Vue dependency, including vue/server-renderer.
  // A pnpm workspace need not expose transitive Vue at its root. Give this
  // isolated site its own explicit package bindings instead of inheriting the
  // checkout's hoisting layout via a whole-node_modules symlink.
  mkdirSync(join(root, 'node_modules/@spellkave'), { recursive: true });
  symlinkSync(dirname(vitepressPackage), join(root, 'node_modules/vitepress'), 'dir');
  symlinkSync(dirname(vitepressRequire.resolve('vue/package.json')), join(root, 'node_modules/vue'), 'dir');
  symlinkSync(join(checkout, 'packages/spellkave-docs-theme'), join(root, 'node_modules/@spellkave/docs-theme'), 'dir');
  const names = ['current', 'failed', 'stale', 'empty', 'scoped', 'unknown', 'version', 'review', 'conflict'];
  for (const name of names) write(`docs/${name}.md`, `# ${name}\n\nControlled fixture only.\n`);
  const pages = () => names.map(name => ({ source: `docs/${name}.md`, kind: 'tutorial', sha256: hash(readFileSync(join(root, `docs/${name}.md`))) }));
  const commit = message => { git('add', '.'); git('commit', '-m', message, '--trailer', 'Assisted-by: codex'); return git('rev-parse', 'HEAD'); };
  git('init', '--initial-branch=main');
  const revision = commit('Add controlled fixture pages');
  const record = (name, sequence, changes = {}) => ({ schemaVersion: 1, kind: 'run',
    id: `${name}-${sequence}`, sequence, source: `docs/${name}.md`, revision,
    sha256: pages().find(page => page.source === `docs/${name}.md`).sha256, versions: { sdk: '0.7.1' },
    method: 'walkthrough', outcome: 'pass', scope: 'page', runId: `${name}-run-${sequence}`,
    date: `2026-01-0${sequence + 2}T00:00:00.000Z`,
    walkthrough: { independent: true, contextId: `${name}-context-${sequence}`, text: 'pass', endState: 'pass', proofId: `${name}-proof-${sequence}` }, ...changes });
  const records = names.filter(name => !['empty', 'review'].includes(name)).flatMap(name => [0, 1, 2].map(n => record(name, n,
    name === 'scoped' ? { scope: 'steps' } : name === 'unknown' ? { outcome: 'unknown' }
      : name === 'version' ? { versions: { sdk: '0.6.1-private.fixture' } } : {})));
  records.push(record('failed', 3, { outcome: 'fail', walkthrough: { ...record('failed', 3).walkthrough, endState: 'fail' } }));
  records.push(record('current', 3, { kind: 'review', method: 'review', explicit: true, actor: 'agent',
    privateIdentity: 'FIXTURE-PRIVATE-IDENTITY', privatePath: '/private/fixture/secret' }));
  records.push(record('review', 0, { kind: 'review', method: 'review', explicit: true, actor: 'human' }));
  records.push(record('conflict', 3, { runId: 'conflict-run-0', outcome: 'fail' }));
  write('.vitepress/page-evidence.json', JSON.stringify(records));
  write('docs/stale.md', '# stale\n\nChanged text after proof.\n');
  const head = commit('Record synthetic evidence separately from its source edit');
  const build = { revision: head, dateTime: '2026-02-01T00:00:00.000Z', dateLabel: '2026-02-01 00:00 UTC' };
  const bridge = () => createPageEvidenceBridge({ root, pages: pages(), build: { ...build, revision: git('rev-parse', 'HEAD') },
    snapshot: revisionSnapshot(root), repository: 'https://example.org/fixture' });
  return { root, git, write, commit, names, pages, records, revision, head, build, record, bridge };
}

export function buildFixtureSite(f) {
  const bridge = new URL('../../lib/docs-page-evidence-inventory.mjs', import.meta.url).href;
  const snapshot = new URL('../../lib/docs-generated-evidence.mjs', import.meta.url).href;
  f.write('.vitepress/theme/index.mjs', `export { default } from '@spellkave/docs-theme';\n`);
  // Use the actual SDK startup bridge, source policy, record reader, collector
  // and renderer. These synthetic receipts exist only in the temporary repo.
  f.write('.vitepress/config.mjs', `import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPageEvidenceBridge } from ${JSON.stringify(bridge)};
import { revisionSnapshot } from ${JSON.stringify(snapshot)};
const root = fileURLToPath(new URL('../', import.meta.url));
const pages = ${JSON.stringify(f.names)}.map(name => ({ source: 'docs/'+name+'.md', kind: 'tutorial', sha256: createHash('sha256').update(readFileSync(root+'docs/'+name+'.md')).digest('hex') }));
const build = { ...${JSON.stringify(f.build)}, revision: execFileSync('git', ['rev-parse','HEAD'], {cwd:root,encoding:'utf8'}).trim() };
const evidence = createPageEvidenceBridge({root,pages,build,snapshot:revisionSnapshot(root),repository:'https://example.org/fixture'});
export default { title:'Evidence fixture', themeConfig:{docsSites:{sites:[],currentId:'sdk'},buildInfo:build,docsRepository:'https://example.org/fixture'}, markdown:{config(md){md.core.ruler.push('sdk-evidence',state=>{
 const heading=state.tokens.findIndex(token=>token.type==='heading_close');
 const row=new state.Token('html_block','',0);row.content=evidence(state.env.relativePath,{tracked:true});state.tokens.splice(heading+1,0,row);
})}} };
`);
  f.commit('Add controlled site build configuration');
  return execFileSync(process.execPath, [join(checkout, 'node_modules/vitepress/bin/vitepress.js'), 'build', f.root], {
    cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
  });
}
