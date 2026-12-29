// Prisma ORM 8 config. Native contract lives in src/prisma/contract.prisma.
import * as dotenv from 'dotenv';
import * as path from 'node:path';
import { definePrismaConfig } from 'prisma/config';
import { defineConfig as definePostgresConfig } from '@prisma/orm-postgres/config';
import { getDotenvLoadOrder } from './src/config/env/env-file-paths';

for (const envPath of getDotenvLoadOrder()) {
  dotenv.config({
    path: path.resolve(__dirname, envPath),
    override: true,
  });
}

const PLACEHOLDER_DATABASE_URL =
  'postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder?schema=public';

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl || databaseUrl.trim() === '') {
  // eslint-disable-next-line error-handling/no-bare-throw-error -- prisma.config.ts runs outside NestJS DI; no DomainFailureException available
  throw new Error(
    'DATABASE_URL environment variable is required but not set. ' +
      'Please define it in your .env file (see docs/environment.md for reference).',
  );
}

const isPlaceholder = databaseUrl === PLACEHOLDER_DATABASE_URL;

export default definePrismaConfig({
  orm: definePostgresConfig({
    contract: 'src/prisma/contract.prisma',
    output: 'generated/prisma8',
    db: {
      connection: isPlaceholder ? undefined : databaseUrl,
    },
  }),
});
