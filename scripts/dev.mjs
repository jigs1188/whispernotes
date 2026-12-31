import { spawn } from 'node:child_process';

const server = spawn('node', ['--watch', 'server/index.js'], { stdio: 'inherit' });
const client = spawn('npm', ['--prefix', 'client', 'run', 'dev'], { stdio: 'inherit' });

function shutdown(code = 0) {
  server.kill('SIGTERM');
  client.kill('SIGTERM');
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
server.on('exit', (code) => {
  if (code) shutdown(code);
});
client.on('exit', (code) => {
  if (code) shutdown(code);
});
