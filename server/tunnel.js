import fs from 'fs';
import { spawn } from 'child_process';
import { CLOUDFLARED_PATH, PORT } from './config.js';

let tunnelProc = null;
let publicUrl = null;
let tunnelStatus = 'idle'; // idle | starting | ready | unavailable

export function getTunnelInfo() {
  return {
    publicUrl,
    status: tunnelStatus,
  };
}

export function startQuickTunnel() {
  if (tunnelProc) return;
  if (!fs.existsSync(CLOUDFLARED_PATH)) {
    tunnelStatus = 'unavailable';
    return;
  }

  tunnelStatus = 'starting';
  try {
    tunnelProc = spawn(
      CLOUDFLARED_PATH,
      ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'],
      { windowsHide: true }
    );

    const parseChunk = (chunk) => {
      const text = chunk.toString();
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && match[0] !== publicUrl) {
        publicUrl = match[0];
        tunnelStatus = 'ready';
        console.log(`   Celular HTTPS: ${publicUrl}  (Funciona sem Firewall + PWA Offline!)`);
      }
    };

    tunnelProc.stdout.on('data', parseChunk);
    tunnelProc.stderr.on('data', parseChunk);

    tunnelProc.on('exit', () => {
      tunnelProc = null;
      if (tunnelStatus === 'starting') tunnelStatus = 'unavailable';
    });

    tunnelProc.on('error', () => {
      tunnelProc = null;
      tunnelStatus = 'unavailable';
    });
  } catch {
    tunnelStatus = 'unavailable';
  }
}

export function stopQuickTunnel() {
  if (tunnelProc) {
    try {
      tunnelProc.kill();
    } catch {
      // ignore
    }
    tunnelProc = null;
  }
}
