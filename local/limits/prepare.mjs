import * as modules from 'node:module';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (!modules.registerHooks) {
  console.error('Atualize para Node.js 24 LTS antes de iniciar os testes locais.');
  process.exit(1);
}
const cwd = fileURLToPath(new URL('./', import.meta.url));
const manifest = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const missing = Object.entries(manifest('package.json').dependencies).some(([name, version]) => {
  try {
    return manifest('node_modules/' + name + '/package.json').version !== version;
  } catch {
    return true;
  }
});
if (missing) {
  console.log('Preparando o banco local e o login de demonstração…');
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'ci', '--prefix', cwd,
    '--ignore-scripts', '--no-audit', '--no-fund'], {cwd, stdio:'inherit'});
  if (result.status !== 0) {
    console.error('Falha na instalação. Verifique sua conexão e execute npm run start:local novamente.');
    process.exit(1);
  }
}
