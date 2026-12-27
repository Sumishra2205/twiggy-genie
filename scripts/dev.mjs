import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['--no-warnings', '--import', 'tsx', 'server/src/index.ts'], {
  stdio: 'inherit',
  env: process.env,
});

const web = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', '--config', 'web/vite.config.ts'],
  { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' }
);

function shutdown() {
  server.kill('SIGTERM');
  web.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.on('exit', (code) => {
  if (code && code !== 0) {
    web.kill('SIGTERM');
    process.exit(code);
  }
});
