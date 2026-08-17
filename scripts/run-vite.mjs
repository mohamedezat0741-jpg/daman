import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const cli = path.resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
if (!fs.existsSync(cli)) {
  console.error('تعذر العثور على Vite داخل node_modules. شغّل npm install أولاً.');
  console.error(`المسار المتوقع: ${path.relative(process.cwd(), cli)}`);
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const isBuild = rawArgs[0] === 'build';
const devPort = String(process.env.DAMAN_VITE_PORT || '5173').trim() || '5173';
const args = isBuild ? rawArgs : [...rawArgs, '--host', '127.0.0.1', '--port', devPort, '--strictPort'];
const child = spawn(process.execPath, [cli, ...args], {
  stdio: 'inherit',
  cwd: process.cwd(),
  env: { ...process.env }
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
