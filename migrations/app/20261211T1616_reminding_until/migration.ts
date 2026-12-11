#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/a6fbc0c66c30ed71a3978da89b44aa6ce35d1e5a00510638ee848a3bc3c9ed8a/contract';
import startContract from '../../snapshots/a6fbc0c66c30ed71a3978da89b44aa6ce35d1e5a00510638ee848a3bc3c9ed8a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d9a27ecc8bb89732bd3444c6a65abb2413f7dc93300cbdcd5d627b1d113f848b/contract';
import endContract from '../../snapshots/d9a27ecc8bb89732bd3444c6a65abb2413f7dc93300cbdcd5d627b1d113f848b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'tasks',
        column: col('reminding_until', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-date@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
