import { Pool } from 'pg';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import contractJson from '../../generated/prisma8/contract.json' with { type: 'json' };
import { AdminRole, UserStatus } from '../../src/common/contracts/prisma.js';
import { loadEnvironment } from '../shared/env.ts';

loadEnvironment();

const [emailArgument, roleArgument] = process.argv.slice(2);
const roles = Object.values(AdminRole);

if (
  emailArgument === undefined ||
  roleArgument === undefined ||
  !roles.includes(roleArgument as AdminRole)
) {
  console.error(`Usage: pnpm admin:seed <verified-user-email> <${roles.join('|')}>`);
  process.exitCode = 1;
} else {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (connectionString === undefined || connectionString.length === 0) {
    console.error('DATABASE_URL is required.');
    process.exitCode = 1;
  } else {
    const email = emailArgument.trim().toLowerCase();
    const role = roleArgument as AdminRole;
    const pool = new Pool({ connectionString });
    const db = postgres({
      contract: contractFromJson(contractJson),
      pg: pool,
    });

    try {
      const user = await db.orm.public.User.where({ email })
        .select('id', 'status', 'isEmailVerified')
        .first();

      if (user === null || user.status !== UserStatus.active || !user.isEmailVerified) {
        console.error('An active user with a verified email is required.');
        process.exitCode = 1;
      } else {
        await db.orm.public.AdminUser.upsert({
          conflictOn: ['userId'],
          create: { userId: user.id, role },
          update: { role },
        });
        console.info(`Granted ${role} to ${email}.`);
      }
    } finally {
      await db.close();
      await pool.end();
    }
  }
}
