import { spawn } from 'node:child_process';
import process from 'node:process';

const args = process.argv.slice(2);
const useCi = args.includes('--ci');
const skipElectron = args.includes('--skip-electron-download');

const npmArgs = [useCi ? 'ci' : 'install'];
if (args.includes('--package-lock-only')) npmArgs.push('--package-lock-only');
if (args.includes('--ignore-scripts')) npmArgs.push('--ignore-scripts');

const env = { ...process.env };
if (skipElectron) {
  env.ELECTRON_SKIP_BINARY_DOWNLOAD = '1';
}

const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', npmArgs, {
  stdio: 'inherit',
  cwd: process.cwd(),
  env
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
