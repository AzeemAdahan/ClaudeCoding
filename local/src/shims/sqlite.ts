// Stand-in for node:sqlite. Implements the slice of DatabaseSync that the server uses, on top of sql.js.
let SQL: any = null;
let seed: Uint8Array | undefined;

/** Call once (after sql.js has loaded) before the server code opens its database. */
export function useSqlJs(runtime: any, data?: Uint8Array) { SQL = runtime; seed = data; }

type Param = string | number | null | bigint | Uint8Array | undefined | boolean;
const clean = (p: Param[]) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'bigint' ? Number(v) : v));

export class StatementSync {
  constructor(private db: DatabaseSync, private sql: string) {}
  private rows(p: Param[], limit = Infinity) {
    const st = this.db.raw.prepare(this.sql);
    try {
      st.bind(clean(p));
      const out: any[] = [];
      while (out.length < limit && st.step()) out.push(st.getAsObject());
      return out;
    } finally { st.free(); }
  }
  all(...p: Param[]) { return this.rows(p); }
  get(...p: Param[]) { return this.rows(p, 1)[0]; }
  run(...p: Param[]) {
    this.db.raw.run(this.sql, clean(p));
    const changes = this.db.raw.getRowsModified();
    const id = this.db.raw.exec('select last_insert_rowid()')[0]?.values[0][0] ?? 0;
    this.db.dirty();
    return { changes, lastInsertRowid: id };
  }
}

export class DatabaseSync {
  raw: any;
  onDirty: (() => void) | null = null;
  constructor(_path?: string) {
    if (!SQL) throw new Error('sql.js is not loaded yet');
    this.raw = new SQL.Database(seed);
    seed = undefined;
  }
  dirty() { this.onDirty?.(); }
  prepare(sql: string) { return new StatementSync(this, sql); }
  exec(sql: string) { this.raw.exec(sql); if (!/^\s*(pragma|select)/i.test(sql)) this.dirty(); }
  /** sql.js drops some pragmas when exporting, so put them back. */
  snapshot(): Uint8Array {
    const bytes = this.raw.export();
    this.raw.exec('pragma foreign_keys = ON');
    return bytes;
  }
  close() { this.raw.close(); }
}
