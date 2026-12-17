import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { TRANSCODED_DIR } from './config.js';

const execFileAsync = promisify(execFile);

const QUALITY_PROFILES = {
  opus48: { ext: '.webm', mime: 'audio/webm', args: ['-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-application', 'audio', '-f', 'webm'] },
  opus64: { ext: '.webm', mime: 'audio/webm', args: ['-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'audio', '-f', 'webm'] },
  opus96: { ext: '.webm', mime: 'audio/webm', args: ['-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on', '-application', 'audio', '-f', 'webm'] },
  aac64: { ext: '.m4a', mime: 'audio/mp4', args: ['-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', '-f', 'mp4'] },
  aac96: { ext: '.m4a', mime: 'audio/mp4', args: ['-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-f', 'mp4'] },
};

const MIME_BY_EXT = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
};

const inFlight = new Map();

export async function getPlayableFile(track, quality = 'original') {
  if (!quality || quality === 'original' || !QUALITY_PROFILES[quality]) {
    const ext = path.extname(track.filePath).toLowerCase();
    return {
      filePath: track.filePath,
      mime: MIME_BY_EXT[ext] || 'audio/mpeg',
      quality: 'original',
    };
  }

  const profile = QUALITY_PROFILES[quality];
  const cacheKey = `${track.id}_${quality}_${Math.round(track.mtimeMs || 0)}${profile.ext}`;
  const outPath = path.join(TRANSCODED_DIR, cacheKey);

  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
    return { filePath: outPath, mime: profile.mime, quality };
  }

  if (inFlight.has(cacheKey)) {
    await inFlight.get(cacheKey);
    return { filePath: outPath, mime: profile.mime, quality };
  }

  const promise = (async () => {
    const tmpPath = `${outPath}.tmp${profile.ext}`;
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', track.filePath, '-vn', ...profile.args, tmpPath],
        { timeout: 120000, windowsHide: true }
      );
      fs.renameSync(tmpPath, outPath);
    } finally {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore
        }
      }
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, promise);
  await promise;
  return { filePath: outPath, mime: profile.mime, quality };
}

export function streamFileWithRange(req, res, filePath, mime) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000');

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', fileSize);
    fs.createReadStream(filePath).pipe(res);
  }
}
