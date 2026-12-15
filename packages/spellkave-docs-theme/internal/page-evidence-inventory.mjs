import { execFileSync } from 'node:child_process';

const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
export const collectableSource = value => typeof value === 'string'
  && /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.md$/.test(value);

function readGit(root, args, input) {
  try {
    return execFileSync('git', ['--no-optional-locks', '--no-replace-objects', '--literal-pathspecs',
      '-c', 'core.fsmonitor=false', ...args], {
      cwd: root, input, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    });
  } catch { return undefined; }
}

/** Private adapter for the existing path collector. Six subprocesses per source
 * inventory, zero subprocesses in its per-page reader. Git parses trailers;
 * only requested public Markdown blobs are read. Full reachable path history,
 * no rename following. Refuse the whole inventory on a failed/truncated read or
 * more than 50,000 blob requests; never present a partial history as complete.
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
    const batch = run(root, ['cat-file', '--batch'], Buffer.from(keys.join('\n') + '\n'));
    if (!batch) return unavailable;
    const blobs = new Map();
    const missing = new Set();
    let offset = 0;
    for (const key of keys) {
      const end = batch.indexOf(10, offset);
      if (end < 0) return unavailable;
      const header = batch.subarray(offset, end).toString('utf8');
      offset = end + 1;
      if (header === `${key} missing`) { missing.add(key); continue; }
      const match = /^([a-f0-9]{40}) blob (\d+)$/.exec(header);
      if (!match) return unavailable;
      const size = Number(match[2]);
      if (!Number.isSafeInteger(size) || offset + size >= batch.length || batch[offset + size] !== 10) return unavailable;
      blobs.set(key, batch.subarray(offset, offset + size));
      offset += size + 1;
    }
    if (offset !== batch.length) return unavailable;
    const sourceRevisions = new Map();
    for (const [source, ids] of history) {
      for (const id of [...ids].reverse()) {
        const parents = commits.get(id).parents.split(' ').filter(sha);
        const content = blobs.get(`${id}:${source}`);
        if (!content || (shallow === 'true' && !parents.length)
          || parents.some(parent => blobs.get(`${parent}:${source}`)?.equals(content))) continue;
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
      if (args[0] === 'cat-file') return blobs.get(args[2]);
      if (args[0] === 'ls-tree') return missing.has(`${args[2]}:${args[4]}`) ? '' : undefined;
      if (args[0] === 'log') return (history.get(args.at(-1)) ?? []).filter(id => ancestors(args[4]).has(id)).join('\n');
      if (args[0] === 'show') {
        const item = commits.get(args[3]);
        if (args[2] === '--format=%P') return item?.parents;
        if (args[2] === '--format=%cI') return item?.date;
        if (args[2] === '--format=%(trailers:key=Assisted-by,valueonly,unfold)') return item?.trailers;
      }
      return undefined;
    };
    reader.sourceRevisions = sourceRevisions;
    return reader;
  } catch { return unavailable; }
}
