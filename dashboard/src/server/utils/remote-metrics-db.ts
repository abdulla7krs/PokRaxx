// @group RemoteMetrics : what the programs of other servers use, noted every half minute while there is a line to them, kept for eight days
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { configPath } from './config-dir';

export interface Note { server: string; name: string; pm_id: number; t: number; cpu: number; memory: number }
const DAY = 864e5, KEEP = 8 * DAY, EVERY = 30e3;

export class RemoteMetrics {
  private db: Database.Database; private cleaned = 0;
  constructor(file = configPath('remote-metrics.db')) {
    fs.mkdirSync(path.dirname(file), { recursive: true }); this.db = new Database(file); this.db.pragma('journal_mode = WAL');
    this.db.exec(`CREATE TABLE IF NOT EXISTS remote_metrics (id INTEGER PRIMARY KEY AUTOINCREMENT, connection_id TEXT NOT NULL, connection_name TEXT NOT NULL, process_name TEXT NOT NULL,
      pm_id INTEGER NOT NULL, timestamp INTEGER NOT NULL, cpu REAL NOT NULL, memory_bytes INTEGER NOT NULL, memory_mb REAL NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_rmet_conn_proc_ts ON remote_metrics (connection_id, process_name, timestamp);
      CREATE INDEX IF NOT EXISTS idx_rmet_conn_ts ON remote_metrics (connection_id, timestamp);`);
  }
  add(notes: Note[], now = Date.now()): void {
    const put = this.db.prepare('INSERT INTO remote_metrics (connection_id, connection_name, process_name, pm_id, timestamp, cpu, memory_bytes, memory_mb) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    this.db.transaction(() => { for (const n of notes) put.run(n.server, '', n.name, n.pm_id, n.t, n.cpu, n.memory, n.memory / 1048576); })();
    if (now - this.cleaned > DAY) { this.cleaned = now; this.db.prepare('DELETE FROM remote_metrics WHERE timestamp < ?').run(now - KEEP); }
  }
  // copies of one program are added together at each moment; a long time is put into as many steps as fit: [when, processor, memory, highest processor]
  of(server: string, name: string, from: number, to: number, points = 500): [number, number, number, number][] {
    const step = Math.max(EVERY, Math.ceil((to - from) / points));
    return (this.db.prepare(`SELECT MAX(t) t, AVG(c) c, AVG(m) m, MAX(c) top FROM (SELECT timestamp t, SUM(cpu) c, SUM(memory_bytes) m FROM remote_metrics
      WHERE connection_id = ? AND process_name = ? AND timestamp BETWEEN ? AND ? GROUP BY timestamp) GROUP BY CAST(t / ? AS INTEGER) ORDER BY 1`).all(server, name, from, to, step) as any[])
      .map(r => [r.t, Math.round(r.c * 10) / 10, Math.round(r.m), Math.round(r.top * 10) / 10]);
  }
  forget(server: string): void { this.db.prepare('DELETE FROM remote_metrics WHERE connection_id = ?').run(server); }
  close(): void { this.db.close(); }
}
export const remoteMetrics = new RemoteMetrics();
