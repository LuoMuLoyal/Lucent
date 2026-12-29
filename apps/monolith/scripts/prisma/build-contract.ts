import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const monolithRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const prismaDir = path.join(monolithRoot, 'src', 'prisma');
const modelDir = path.join(prismaDir, 'models');

const header = readFileSync(
  path.join(prismaDir, 'contract-header.prisma'),
  'utf8',
).trimEnd();

const modelFiles = readdirSync(modelDir)
  .filter((file) => file.endsWith('.prisma'))
  .sort();

const blocks = modelFiles.map((file) => {
  const content = readFileSync(path.join(modelDir, file), 'utf8').trim();
  const indented = content
    .split(/\r?\n/)
    .map((line) => (line.length > 0 ? `  ${line}` : ''))
    .join('\n');
  return `  // ── ${file} ───────────────────────────────────────────────\n${indented}`;
});

const output = `${header}\n\nnamespace public {\n${blocks.join('\n\n')}\n}\n`;
writeFileSync(path.join(prismaDir, 'contract.prisma'), output);
console.log(
  `Built Prisma contract from ${String(modelFiles.length)} model files.`,
);
