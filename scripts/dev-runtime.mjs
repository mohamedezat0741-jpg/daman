import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';

const projectRoot = process.cwd();
const nodeExec = process.execPath;
const npmCli = process.env.npm_execpath || path.resolve(process.execPath, '..', '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');

function sanitizeEnv(env) {
  const next = {};
  for (const [key, value] of Object.entries(env || {})) {
    if (!key || key.startsWith('=')) continue;
    if (value == null) continue;
    next[key] = String(value);
  }
  return next;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function findPort(start = 5173, attempts = 15) {
  for (let port = start; port < start + attempts; port += 1) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`No free Vite port found between ${start} and ${start + attempts - 1}.`);
}

function spawnManaged(name, scriptName, env) {
  const child = spawn(nodeExec, [npmCli, 'run', scriptName], {
    cwd: projectRoot,
    env: sanitizeEnv(env),
    stdio: 'inherit',
    shell: false
  });
  child.on('error', (error) => {
    console.error(`[dev-runtime] failed to start ${name}`, error);
  });
  return child;
}

const vitePort = await findPort();
const viteUrl = `http://127.0.0.1:${vitePort}`;
console.info(`[dev-runtime] using UI port ${vitePort}`);

const sharedEnv = {
  ...process.env,
  DAMAN_VITE_PORT: String(vitePort),
  DAMAN_VITE_URL: viteUrl
};

const children = [
  spawnManaged('dev:ui', 'dev:ui', sharedEnv),
  spawnManaged('dev:electron', 'dev:electron', sharedEnv)
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }
  }
  process.exit(code);
}

for (const child of children) {
  child.on('exit', (code) => {
    if (shuttingDown) return;
    shutdown(code ?? 0);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
