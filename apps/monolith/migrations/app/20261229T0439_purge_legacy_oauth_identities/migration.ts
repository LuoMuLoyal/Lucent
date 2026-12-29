#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/7ed1c2a830bbb421965db48a2fdef7aed151c93585b5f4075dcee075c1989b48/contract';
import endContract from '../../snapshots/7ed1c2a830bbb421965db48a2fdef7aed151c93585b5f4075dcee075c1989b48/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d54940e30d1eff2e37317fd4ab46a2cc63d370413bc4ab374917642b7664ffcd/contract';
import startContract from '../../snapshots/d54940e30d1eff2e37317fd4ab46a2cc63d370413bc4ab374917642b7664ffcd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

const { sql: db } = postgres({ contract: contractFromJson<End>(endContract) });

const LEGACY_PROVIDERS = [
  'wechat_web',
  'wechat_mobile',
  'apple',
  'qq',
  'google',
] as const;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dataTransform(this.endContract, 'delete-legacy-oauth-identities', {
        check: () =>
          db.public.accounts
            .select('id')
            .where((f, fns) => fns.in(f.provider_id, [...LEGACY_PROVIDERS]))
            .limit(1),
        run: () =>
          db.public.accounts
            .delete()
            .where((f, fns) => fns.in(f.provider_id, [...LEGACY_PROVIDERS])),
      }),
      this.dropIndex({
        schema: 'public',
        table: 'accounts',
        index: 'accounts_provider_union_id_idx',
      }),
      this.dropColumn({
        schema: 'public',
        table: 'accounts',
        column: 'provider_union_id',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
