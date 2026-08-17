import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import fs from 'node:fs';

const projectRoot = process.cwd();
const isWin = process.platform === 'win32';
const nodeExec = process.execPath;
const npmCli = process.env.npm_execpath || path.resolve(process.execPath, '..', '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
const electronExec = path.resolve(projectRoot, 'node_modules', 'electron', 'dist', isWin ? 'electron.exe' : 'electron');
const mainFile = path.join(projectRoot, 'dist', 'electron', 'app', 'electron', 'main.js');
const devServerUrl = process.env.DAMAN_VITE_URL || 'http://127.0.0.1:5173';
const devUserDataDir = path.join(projectRoot, '.dev-runtime', `electron-profile-${process.pid}`);
fs.mkdirSync(devUserDataDir, { recursive: true });
const electronEnv = {
  ...process.env,
  DAMAN_VITE_URL: devServerUrl,
  DAMAN_ELECTRON_USER_DATA_DIR: devUserDataDir
};
delete electronEnv.ELECTRON_RUN_AS_NODE;

function runNodeScript(script, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(nodeExec, [script, ...args], {
      stdio: 'inherit',
      cwd: projectRoot,
      env: { ...process.env },
      shell: false
    });
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${path.basename(script)} exited with ${code}`)));
    child.on('error', reject);
  });
}

function waitForVite(url, timeoutMs = 60000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if ((res.statusCode ?? 500) < 500) return resolve();
        retry();
      });
      req.on('error', retry);
    };
    const retry = () => {
      if (Date.now() - started > timeoutMs) return reject(new Error(`Timed out waiting for ${url}`));
      setTimeout(attempt, 750);
    };
    attempt();
  });
}

if (!fs.existsSync(electronExec)) {
  console.error('Electron binary not found. Run npm install first.');
  process.exit(1);
}

await runNodeScript(npmCli, ['run', 'build:electron']);
await waitForVite(devServerUrl);

const electronArgs = isWin
  ? ['--disable-gpu', '--in-process-gpu', '--disable-gpu-compositing', '--no-sandbox', '--password-store=basic', mainFile]
  : [mainFile];

const child = spawn(electronExec, electronArgs, {
  stdio: 'inherit',
  cwd: projectRoot,
  env: electronEnv,
  shell: false
});

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
