import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (!process.env.DATABASE_URL?.trim()) {
  console.error('Configure DATABASE_URL do Neon em .env.local. Para importar as variáveis Development do projeto vinculado, execute npx vercel env pull .env.local.');
  process.exit(1);
}
const cli = fileURLToPath(new URL('../node_modules/vercel/dist/vc.js', import.meta.url));
if (!existsSync(cli)) {
  console.error('Instale a Vercel CLI do projeto com npm ci.');
  process.exit(1);
}
const child = spawnSync(process.execPath, [cli, 'dev', ...process.argv.slice(2)], {stdio:'inherit',env:{...process.env,WORLD_SCENARIO_LOCAL:'1'}});
process.exitCode = child.status ?? 1;
