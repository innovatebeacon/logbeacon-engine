import Dexie, { Table } from 'dexie';

export interface LogEntry {
  id?: number;
  timestamp: string;
  method: string;
  status: number;
  path: string;
  message: string;
  log_type: string;
}

export class LogDatabase extends Dexie {
  logs!: Table<LogEntry>;

  constructor() {
    super('LogBeaconDB');
    // Index timestamp, status, and method for fast querying
    this.version(1).stores({
      logs: '++id, timestamp, status, method, log_type'
    });
  }

  // Rolling window strategy to prevent exceeding 500,000 records
  async enforceRollingWindow(limit = 500000) {
    const count = await this.logs.count();
    if (count > limit) {
      const recordsToDelete = count - limit;
      // Get the IDs of the oldest records to delete
      const oldestLogs = await this.logs.orderBy('id').limit(recordsToDelete).primaryKeys();
      await this.logs.bulkDelete(oldestLogs);
    }
  }
}

export const db = new LogDatabase();
