import path from 'path';
import os from 'os';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const SERVER_DIR = __dirname;
export const DATA_DIR = path.join(SERVER_DIR, 'data');
export const COVERS_DIR = path.join(DATA_DIR, 'covers');
export const TRANSCODED_DIR = path.join(DATA_DIR, 'transcoded');
export const DB_PATH = path.join(DATA_DIR, 'db.json');
export const BIN_DIR = path.join(ROOT_DIR, 'bin');
export const YT_DLP_PATH = path.join(BIN_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
export const CLOUDFLARED_PATH = path.join(BIN_DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
export const DEFAULT_MUSIC_DIR = path.join(ROOT_DIR, 'musicas');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

export const PORT = Number(process.env.PORT || 3333);

export const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.flac',
  '.ogg',
  '.opus',
  '.wav',
  '.aac',
  '.webm',
  '.mp4',
]);

// Ensure required directories exist
for (const dir of [DATA_DIR, COVERS_DIR, TRANSCODED_DIR, DEFAULT_MUSIC_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        // Prioritize Wi-Fi / private LAN ranges over virtual adapters
        const isPrivate =
          net.address.startsWith('192.168.') ||
          net.address.startsWith('10.') ||
          /^172\.(1[6-9]|2\d|3[0-1])\./.test(net.address);
        const lowerName = name.toLowerCase();
        const isVirtual =
          lowerName.includes('vethernet') ||
          lowerName.includes('wsl') ||
          lowerName.includes('virtual') ||
          lowerName.includes('vmware') ||
          lowerName.includes('docker') ||
          lowerName.includes('vbox');
        addresses.push({
          interface: name,
          address: net.address,
          priority: (isPrivate ? 10 : 0) + (isVirtual ? -5 : 5) + (lowerName.includes('wi-fi') || lowerName.includes('wifi') ? 3 : 0),
        });
      }
    }
  }
  addresses.sort((a, b) => b.priority - a.priority);
  return addresses;
}
