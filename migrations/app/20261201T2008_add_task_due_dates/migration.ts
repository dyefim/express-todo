#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/8e72280dde8b32d5be18c4b24414ff5106a8506b38c40b87a4d7aedc6418e115/contract';
import startContract from '../../snapshots/8e72280dde8b32d5be18c4b24414ff5106a8506b38c40b87a4d7aedc6418e115/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a6fbc0c66c30ed71a3978da89b44aa6ce35d1e5a00510638ee848a3bc3c9ed8a/contract';
import endContract from '../../snapshots/a6fbc0c66c30ed71a3978da89b44aa6ce35d1e5a00510638ee848a3bc3c9ed8a/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('due_at', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-date@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('remind_at', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-date@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('reminded_at', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-date@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
