import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../lib/store.js';

export function makeTempStore(prefix = 'dsh-memory-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const store = openStore({
    dir,
    dbFile: path.join(dir, 'memory.db'),
    backupDir: path.join(dir, 'backups'),
    deletionsFile: path.join(dir, 'deletions.jsonl'),
    logger: () => {},
  });
  return {
    dir,
    store,
    cleanup() {
      try { store.close(); } catch {}
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    },
  };
}

export function ageMemory(store, id, days) {
  const at = Date.now() - days * 86400000;
  store.db.prepare('UPDATE memories SET created_at = ?, last_seen_at = ?, last_recall_at = NULL WHERE id = ?')
    .run(at, at, id);
}
