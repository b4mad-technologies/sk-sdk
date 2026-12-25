import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const collectableSource = value => typeof value === 'string'
  && /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.md$/.test(value);

function readGit(root, args, input, output) {
  try {
    const result = execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '--literal-pathspecs',
      '-c', 'core.fsmonitor=false', ...args], {
      cwd: root, input, stdio: ['pipe', output ?? 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    });
    return output === undefined ? result : true;
  } catch { return undefined; }
}

function blobHashes(root, objects, run) {
  const directory = mkdtempSync(join(tmpdir(), 'page-evidence-blobs-'));
  const file = openSync(join(directory, 'batch'), 'w+', 0o600);
  try {
    if (!run(root, ['cat-file', '--batch'], Buffer.from([...objects.keys()].join('\n') + '\n'), file)) return;
    const expected = [...objects].reduce((sum, [id, size]) => sum + `${id} blob ${size}\n`.length + size + 1, 0);
    if (fstatSync(file).size !== expected) return;
    const hashes = new Map();
    let offset = 0;
    for (const [id, size] of objects) {
      const header = Buffer.from(`${id} blob ${size}\n`);
      const actual = Buffer.alloc(header.length);
      if (readSync(file, actual, 0, actual.length, offset) !== actual.length || !actual.equals(header)) return;
      offset += actual.length;
      // Only a fixed-size chunk is kept in memory, even for large public pages.
      const buffer = Buffer.alloc(Math.min(size + 1, 64 * 1024));
      const hash = createHash('sha256');
      let remaining = size;
      while (remaining) {
        const length = Math.min(buffer.length, remaining);
        if (readSync(file, buffer, 0, length, offset) !== length) return;
        hash.update(buffer.subarray(0, length));
        offset += length;
        remaining -= length;
      }
      if (readSync(file, buffer, 0, 1, offset++) !== 1 || buffer[0] !== 10) return;
      hashes.set(id, hash.digest('hex'));
    }
    return hashes;
  } finally { closeSync(file); rmSync(directory, { recursive: true, force: true }); }
}

/** Private adapter for the existing path collector. Seven subprocesses per source
 * inventory, zero subprocesses in its per-page reader. Git parses trailers;
 * only requested public Markdown blobs are read. Full reachable path history,
 * no rename following. Refuse the whole inventory on a failed/truncated read or
 * more than 50,000 blob requests, 8 MiB per blob or 512 MiB of unique blobs;
 * never present a partial history as complete. Batch bytes are hashed in chunks
 * from a private temporary file, removed even on failure, not kept in memory.
 * No names, emails, subjects or raw commit messages are requested.
 */
export function pageEvidenceInventory({ root, publicSources, records = [] }, run = readGit) {
  const unavailable = () => undefined;
  const sources = [...new Set(publicSources.filter(collectableSource))];
  const read = args => run(root, args)?.toString('utf8').trim();
  try {
    const top = read(['rev-parse', '--show-toplevel']);
    const head = read(['rev-parse', '--verify', 'HEAD^{commit}']);
    const shallow = read(['rev-parse', '--is-shallow-repository']);
    if (!top || !sha(head) || !['true', 'false'].includes(shallow)) return unavailable;
    const metadata = run(root, ['log', '--reverse', '--topo-order', '-z',
      '--format=%H%x00%P%x00%cI%x00%(trailers:key=Assisted-by,valueonly,unfold)', head]);
    if (!metadata) return unavailable;
    const fields = metadata.toString('utf8').split('\0');
    if (fields.pop() !== '' || fields.length % 4) return unavailable;
    const commits = new Map();
    for (let i = 0; i < fields.length; i += 4) {
      const [id, parents, date, trailers] = fields.slice(i, i + 4);
      if (!sha(id) || (parents && !parents.split(' ').every(sha))) return unavailable;
      commits.set(id, { parents, date, trailers });
    }
    const ancestry = new Map();
    const ancestors = ref => {
      if (!ancestry.has(ref)) {
        const found = new Set();
        const pending = [ref];
        while (pending.length) {
          const id = pending.pop();
          if (found.has(id) || !commits.has(id)) continue;
          found.add(id);
          pending.push(...commits.get(id).parents.split(' ').filter(sha));
        }
        ancestry.set(ref, found);
      }
      return ancestry.get(ref);
    };
    const paths = run(root, ['log', '--reverse', '--topo-order', '--full-history',
      '--diff-merges=first-parent', '--raw', '--no-abbrev', '--no-renames', '--format=%H', '-z', head, '--', ...sources]);
    if (!paths) return unavailable;
    const history = new Map(sources.map(source => [source, []]));
    const requests = new Set(sources.map(source => `${head}:${source}`));
    let commit;
    const tokens = paths.toString('utf8').split('\0');
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i].trim();
      if (sha(token)) { commit = token; continue; }
      if (!token.startsWith(':')) continue;
      const source = tokens[++i];
      if (!commits.has(commit) || !history.has(source)) return unavailable;
      history.get(source).push(commit);
      for (const ref of [commit, ...commits.get(commit).parents.split(' ').filter(sha)]) requests.add(`${ref}:${source}`);
    }
    for (const record of records) {
      if (history.has(record?.source) && sha(record.revision) && commits.has(record.revision)) requests.add(`${record.revision}:${record.source}`);
    }
    if (requests.size > 50_000) return unavailable;
    const keys = [...requests];
    // Resolve expressions in one batch, then read each distinct object once.
    // Source-only commits and parents often share large generated blobs; reading
    // the same bytes for every expression would exceed the memory budget.
    const checked = run(root, ['cat-file', '--batch-check'], Buffer.from(keys.join('\n') + '\n'));
    if (!checked) return unavailable;
    const checks = checked.toString('utf8').split('\n');
    if (checks.pop() !== '' || checks.length !== keys.length) return unavailable;
    const objectIds = new Map();
    const objects = new Map();
    const missing = new Set();
    for (let i = 0; i < keys.length; i++) {
      if (checks[i] === `${keys[i]} missing`) { missing.add(keys[i]); continue; }
      const match = /^([a-f0-9]{40}) blob (\d+)$/.exec(checks[i]);
      if (!match || !Number.isSafeInteger(Number(match[2])) || Number(match[2]) > 8 * 1024 * 1024) return unavailable;
      objectIds.set(keys[i], match[1]);
      objects.set(match[1], Number(match[2]));
    }
    if ([...objects.values()].reduce((sum, size) => sum + size, 0) > 512 * 1024 * 1024) return unavailable;
    const contents = blobHashes(root, objects, run);
    if (!contents) return unavailable;
    const blobs = new Map([...objectIds].map(([key, id]) => [key, contents.get(id)]));
    // A page's edits follow the rule of the page date, sourceCommits in
    // scripts/lib/docs-source-date.mjs: Git's merge simplification (sk-6mkr).
    // Rebuilt here from the batch so that Git calls stay independent of pages:
    // walk from HEAD; a merge that kept a parent's text follows that parent only
    // and, like `git log -- path`, is not listed itself.
    for (const [source, ids] of history) {
      const changed = new Set(ids);
      const text = ref => missing.has(`${ref}:${source}`) ? 'missing' : blobs.get(`${ref}:${source}`);
      const kept = new Set();
      const hidden = new Set();
      const pending = [head];
      while (pending.length) {
        const id = pending.pop();
        if (kept.has(id) || !commits.has(id)) continue;
        kept.add(id);
        const parents = commits.get(id).parents.split(' ').filter(sha);
        if (parents.length < 2) { pending.push(...parents); continue; }
        // Not listed: the merge kept its first parent's text.
        if (!changed.has(id)) { pending.push(parents[0]); continue; }
        const same = parents.find(parent => text(parent) !== undefined && text(parent) === text(id));
        if (same !== undefined) hidden.add(id);
        pending.push(...(same === undefined ? parents : [same]));
      }
      history.set(source, ids.filter(id => kept.has(id) && !hidden.has(id)));
    }
    const sourceRevisions = new Map();
    for (const [source, ids] of history) {
      for (const id of [...ids].reverse()) {
        const parents = commits.get(id).parents.split(' ').filter(sha);
        const content = blobs.get(`${id}:${source}`);
        if (!content || content !== blobs.get(`${head}:${source}`) || (shallow === 'true' && !parents.length)
          || parents.some(parent => blobs.get(`${parent}:${source}`) === content)) continue;
        sourceRevisions.set(source, id);
        break;
      }
    }
    const reader = (_root, args) => {
      if (args[0] === 'rev-parse') {
        if (args[1] === '--show-toplevel') return top;
        if (args[1] === '--verify') return head;
        if (args[1] === '--is-shallow-repository') return shallow;
      }
      if (args[0] === 'merge-base') return ancestors(args[3]).has(args[2]) ? '' : undefined;
      if (args[0] === 'ls-tree') return missing.has(`${args[2]}:${args[4]}`) ? '' : undefined;
      if (args[0] === 'log') return (history.get(args.at(-1)) ?? []).filter(id => ancestors(args[3]).has(id)).reverse()
        .map(id => `${id} ${commits.get(id).date}`).join('\n');
      if (args[0] === 'show') {
        const item = commits.get(args[3]);
        if (args[2] === '--format=%P') return item?.parents;
        if (args[2] === '--format=%cI') return item?.date;
        if (args[2] === '--format=%(trailers:key=Assisted-by,valueonly,unfold)') return item?.trailers;
      }
      return undefined;
    };
    reader.blobHash = (ref, source) => blobs.get(`${ref}:${source}`);
    reader.sourceRevisions = sourceRevisions;
    return reader;
  } catch { return unavailable; }
}
