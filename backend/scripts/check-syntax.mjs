import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const roots = ['api', 'backend', 'frontend', 'lib'];
const ignoredDirectories = new Set(['vendor']);
const files = [];

function collect(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    const info = statSync(path);
    if (info.isDirectory()) {
      if (!ignoredDirectories.has(entry)) collect(path);
    } else if (/\.(?:js|mjs)$/.test(entry)) {
      files.push(path);
    }
  }
}

for (const root of roots) collect(root);

for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}

process.stdout.write(`Sintaxe validada em ${files.length} arquivos JavaScript.\n`);
