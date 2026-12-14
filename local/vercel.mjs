import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (!process.env.DATABASE_URL?.trim()) {
  console.error('Configure DATABASE_URL de desenvolvimento em .env.local ou use npm run start:local para o teste isolado.');
  process.exit(1);
}
const cli = fileURLToPath(new URL('../node_modules/vercel/dist/vc.js', import.meta.url));
if (!existsSync(cli)) {
  console.error('Instale a Vercel CLI do projeto com npm ci.');
  process.exit(1);
}
const child = spawnSync(process.execPath, [cli, 'dev', ...process.argv.slice(2)], {stdio:'inherit'});
process.exitCode = child.status ?? 1;
