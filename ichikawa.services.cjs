/**
 * Ichikawa - Windows SERVICE definitions (replaces ecosystem.config.cjs, the old PM2 file - 15DEC26).
 *
 * Steven 15DEC26: every side app moves off PM2 onto Windows services, same as TOGE. The app is a
 * WinSW service running as Steven's login; the nightly is a Task Scheduler job. Do not `pm2 start`
 * anything here. Maker: C:\dev\kage-gumi\scripts\svc\kg-svc.mjs (stage / cutover / probe / start /
 * stop / restart); the one elevated step is scripts\svc\install-services.ps1.
 * Display names: "KG - Ichikawa"; the service id stays kage-gumi-ichikawa (scripts address the id).
 * Logs: C:\dev\kg-logs\<name>\.
 */
const path = require('path');
const ROOT = __dirname;
const NODE = 'C:\\Program Files\\nodejs\\node.exe';

module.exports = {
  services: [
    {
      name: 'kage-gumi-ichikawa',
      display: 'KG - Ichikawa',
      description: 'Ichikawa - market scout web app (127.0.0.1:5273)',
      exe: NODE,
      args: [path.join(ROOT, 'server', 'index.js')],
      cwd: ROOT,
      env: { ICHIKAWA_PORT: '5273' },
      start: 'auto',
      health: 'http://127.0.0.1:5273/api/health',
    },
  ],
  tasks: [
    {
      // Night shift: one nightly/PLAN.md item a night, gated, deployed, smoke-tested by
      // nightly/run.mjs (its own time-window guard). Pause: .nightly/PAUSED.
      name: 'kage-gumi-ichikawa-nightly',
      description: 'KG - Ichikawa - Nightly: night shift (nightly/run.mjs)',
      exe: NODE,
      args: [path.join(ROOT, 'nightly', 'run.mjs')],
      cwd: ROOT,
      daily: '01:00',
      timeLimitMin: 180,
    },
  ],
};
