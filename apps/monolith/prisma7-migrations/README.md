# Prisma 7 migration history (archived)

This directory is a read-only archive of the 112 `migration.sql` files and
`migration_lock.toml` that were active before the Prisma 8 cutover. Prisma 8
uses the contract + migration graph under `apps/monolith/migrations/`.

The files are kept for audit and schema archaeology only. They are not
executed by any script. The Prisma 8 baseline is
`migrations/app/20261226T0612_baseline/`; schema equivalence against this
history is verified by comparing `src/prisma/models/*.prisma` with the Prisma 7
`prisma/models/*.prisma` from commit `81821cca`.
