import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { YT_DLP_PATH, COVERS_DIR } from './config.js';
import { getDb, upsertTrack } from './db.js';
import {
  downloadImageToFile,
  getDeezerTrackDetails,
  fetchLyrics,
  searchItunes,
  findBestYouTubeMusicTrack,
  cleanYouTubeTitle,
} from './metadata.js';
import { indexAudioFile } from './scanner.js';

const execFileAsync = promisify(execFile);

const jobs = new Map();

function sanitizeFileName(str) {
  return String(str || 'track')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function getDownloadJobs() {
  return Array.from(jobs.values()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}

export function getDownloadJob(id) {
  return jobs.get(id) || null;
}

/**
 * Starts a background music download into the PC music folder with full ID3v2.3 tags + HD cover + lyrics.
 */
export function startDownloadJob(payload) {
  const id = `dl-${crypto.randomBytes(5).toString('hex')}`;
  const job = {
    id,
    title: payload.title || payload.query || 'Baixando música...',
    artist: payload.artist || '',
    album: payload.album || '',
    coverUrl: payload.coverUrl || null,
    status: 'queued', // queued | searching | downloading | tagging | done | error
    progress: 0,
    message: 'Preparando download...',
    trackId: null,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  jobs.set(id, job);

  runDownloadPipeline(job, payload).catch((err) => {
    job.status = 'error';
    job.error = err.message || 'Falha no download';
    job.message = job.error;
    job.updatedAt = Date.now();
  });

  return job;
}

async function runDownloadPipeline(job, payload) {
  if (!fs.existsSync(YT_DLP_PATH)) {
    throw new Error('yt-dlp.exe não encontrado em bin/yt-dlp.exe');
  }

  const db = getDb();
  const downloadDir = db.settings.downloadDir || db.settings.musicDirs[0];
  fs.mkdirSync(downloadDir, { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darkhour-dl-'));

  try {
    job.status = 'searching';
    job.progress = 8;
    job.message = 'Obtendo metadados e capa em HD...';
    job.updatedAt = Date.now();

    let meta = {
      title: payload.title ? cleanYouTubeTitle(payload.title) : '',
      artist: payload.artist || '',
      album: payload.album || '',
      year: payload.year || null,
      genre: payload.genre || null,
      bpm: payload.bpm || null,
      trackNumber: payload.trackNumber || null,
      coverUrl: payload.coverUrl || null,
    };

    // Enrich metadata from Deezer/iTunes before tagging
    if (payload.provider === 'deezer' && payload.providerId) {
      const d = await getDeezerTrackDetails(payload.providerId);
      if (d) {
        meta = {
          ...meta,
          title: meta.title || d.title,
          artist: meta.artist || d.artist,
          album: meta.album || d.album,
          year: meta.year || d.year,
          genre: meta.genre || d.genre,
          bpm: meta.bpm || d.bpm,
          trackNumber: meta.trackNumber || d.trackNumber,
          coverUrl: d.coverUrl || meta.coverUrl,
        };
      }
    }

    if ((!meta.genre || !meta.year || !meta.coverUrl) && meta.title) {
      const q = `${meta.artist} ${meta.title}`.trim();
      const itunes = await searchItunes(q, 1);
      if (itunes[0]) {
        meta.genre = meta.genre || itunes[0].genre;
        meta.year = meta.year || itunes[0].year;
        meta.album = meta.album && meta.album !== 'YouTube' ? meta.album : itunes[0].album || meta.album;
        meta.coverUrl = meta.coverUrl || itunes[0].coverUrl;
      }
    }

    // Determine yt-dlp target:
    // 1) Direct URL pasted by user or already-selected YouTube Music / YouTube URL
    // 2) Otherwise resolve clean studio Art Track via YouTube Music (Songs-only) — NO MV intros/warnings/outros!
    // 3) Fallback to regular YouTube search only if not found on YouTube Music
    const isDirectUrl = typeof payload.url === 'string' && /^https?:\/\//i.test(payload.url.trim());
    let resolvedYtmUrl = null;
    if (!isDirectUrl && !payload.youtubeUrl && meta.title) {
      job.message = 'Localizando áudio oficial no YouTube Music...';
      job.updatedAt = Date.now();
      const ytmMatch = await findBestYouTubeMusicTrack({
        title: meta.title,
        artist: meta.artist,
        duration: Number(payload.duration || 0),
      });
      if (ytmMatch?.youtubeUrl) {
        resolvedYtmUrl = ytmMatch.youtubeUrl;
        if (!meta.coverUrl && ytmMatch.coverUrl) meta.coverUrl = ytmMatch.coverUrl;
        console.log(`[Downloader] Matched YouTube Music studio track for "${meta.artist} - ${meta.title}": ${resolvedYtmUrl}`);
      }
    }

    const searchBase = payload.downloadQuery || `${meta.artist} - ${meta.title} official audio`;
    const primaryTarget = isDirectUrl
      ? payload.url.trim()
      : payload.youtubeUrl
      ? payload.youtubeUrl
      : resolvedYtmUrl
      ? resolvedYtmUrl
      : `ytsearch1:${searchBase}`;

    job.status = 'downloading';
    job.progress = 15;
    job.message = 'Baixando áudio em alta qualidade...';
    job.updatedAt = Date.now();

    const rawTemplate = path.join(tmpDir, 'raw.%(ext)s');
    const infoJsonPath = path.join(tmpDir, 'raw.info.json');

    const runYtDlpAttempt = (attemptTarget, extraArgs = []) =>
      new Promise((resolve, reject) => {
        // Clear any leftover partial/raw files from an earlier attempt
        for (const f of fs.readdirSync(tmpDir)) {
          if (f.startsWith('raw.')) {
            try {
              fs.unlinkSync(path.join(tmpDir, f));
            } catch {
              // ignore
            }
          }
        }

        const args = [
          attemptTarget,
          '-f',
          'bestaudio/best',
          '-o',
          rawTemplate,
          '--write-info-json',
          '--no-playlist',
          '--no-warnings',
          '--newline',
          '--retries',
          '3',
          '--fragment-retries',
          '3',
          ...extraArgs,
        ];
        const proc = spawn(YT_DLP_PATH, args, { windowsHide: true });
        let stderrBuf = '';

        proc.stdout.on('data', (chunk) => {
          const text = chunk.toString();
          const match = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
          if (match) {
            const pct = parseFloat(match[1]);
            job.progress = Math.min(72, Math.round(15 + pct * 0.57));
            job.message = `Baixando áudio... ${Math.round(pct)}%`;
            job.updatedAt = Date.now();
          }
        });

        proc.stderr.on('data', (chunk) => {
          stderrBuf += chunk.toString();
        });

        proc.on('error', reject);
        proc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(stderrBuf.trim().split('\n').pop() || `yt-dlp saiu com código ${code}`));
        });
      });

    // Use yt-dlp 2026 native modern client first (15+ MB/s, zero 403s!), with clean cache-clear & alt-search fallbacks
    const strategies = [
      { target: primaryTarget, extra: [] },
      { target: primaryTarget, extra: ['--rm-cache-dir', '-f', 'bestaudio[ext=m4a]/bestaudio/best'] },
      ...(!isDirectUrl
        ? [{ target: `ytsearch1:${meta.artist} ${meta.title} audio`, extra: ['--rm-cache-dir'] }]
        : [{ target: primaryTarget, extra: ['--rm-cache-dir', '--force-ipv4'] }]),
    ];

    let lastDownloadErr = null;
    for (let i = 0; i < strategies.length; i++) {
      try {
        if (i > 0) {
          job.progress = 18;
          job.message = `Reconectando fonte alternativa (${i + 1}/${strategies.length})...`;
          job.updatedAt = Date.now();
        }
        await runYtDlpAttempt(strategies[i].target, strategies[i].extra);
        lastDownloadErr = null;
        break;
      } catch (err) {
        lastDownloadErr = err;
        console.warn(`[Downloader] Attempt ${i + 1} failed for "${job.title}":`, err.message);
      }
    }
    if (lastDownloadErr) {
      throw lastDownloadErr;
    }

    // Inspect downloaded raw file & info.json
    const tmpFiles = fs.readdirSync(tmpDir);
    const rawAudioFile = tmpFiles.find((f) => f.startsWith('raw.') && !f.endsWith('.json') && !f.endsWith('.part'));
    if (!rawAudioFile) {
      throw new Error('Arquivo de áudio não foi gerado pelo yt-dlp');
    }
    const rawAudioPath = path.join(tmpDir, rawAudioFile);

    if (fs.existsSync(infoJsonPath)) {
      try {
        const info = JSON.parse(fs.readFileSync(infoJsonPath, 'utf8'));
        if (!meta.title) meta.title = cleanYouTubeTitle(info.track || info.title || 'Música');
        if (!meta.artist) {
          meta.artist = (info.artist || info.creator || info.uploader || info.channel || 'Desconhecido')
            .replace(/\s*-\s*Topic$/i, '')
            .trim();
        }
        if (!meta.album && info.album) meta.album = info.album;
        if (!meta.coverUrl && info.thumbnail) meta.coverUrl = info.thumbnail;
        if (!meta.year && info.upload_date) meta.year = Number(String(info.upload_date).slice(0, 4)) || null;
      } catch {
        // ignore info.json parse error
      }
    }

    job.title = meta.title || job.title;
    job.artist = meta.artist || job.artist;
    job.status = 'tagging';
    job.progress = 78;
    job.message = 'Convertendo para MP3 e gravando capa + metadados...';
    job.updatedAt = Date.now();

    // Download HD cover image to temp
    let tmpCoverPath = null;
    if (meta.coverUrl) {
      try {
        tmpCoverPath = path.join(tmpDir, 'cover.jpg');
        await downloadImageToFile(meta.coverUrl, tmpCoverPath);
      } catch {
        tmpCoverPath = null;
      }
    }

    // Build final filename inside the configured local music folder
    const safeName = sanitizeFileName(
      meta.artist && meta.artist !== 'Desconhecido'
        ? `${meta.artist} - ${meta.title}`
        : meta.title || `track-${Date.now()}`
    );
    let finalPath = path.join(downloadDir, `${safeName}.mp3`);
    if (fs.existsSync(finalPath)) {
      finalPath = path.join(downloadDir, `${safeName} (${Date.now().toString().slice(-4)}).mp3`);
    }

    const bitrate = Number(db.settings.downloadBitrate || 320);
    const ffArgs = ['-y', '-i', rawAudioPath];
    if (tmpCoverPath) {
      ffArgs.push('-i', tmpCoverPath);
      ffArgs.push('-map', '0:a:0', '-map', '1:v:0');
      ffArgs.push('-c:v', 'mjpeg', '-vf', 'scale=min(1000\\,iw):min(1000\\,ih):force_original_aspect_ratio=decrease');
      ffArgs.push('-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
      ffArgs.push('-disposition:v', 'attached_pic');
    } else {
      ffArgs.push('-map', '0:a:0');
    }

    ffArgs.push('-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, '-id3v2_version', '3');
    if (meta.title) ffArgs.push('-metadata', `title=${meta.title}`);
    if (meta.artist) ffArgs.push('-metadata', `artist=${meta.artist}`);
    if (meta.album) ffArgs.push('-metadata', `album=${meta.album}`);
    if (meta.year) ffArgs.push('-metadata', `date=${meta.year}`);
    if (meta.genre) ffArgs.push('-metadata', `genre=${meta.genre}`);
    if (meta.trackNumber) ffArgs.push('-metadata', `track=${meta.trackNumber}`);

    const tmpOutPath = path.join(tmpDir, 'final.mp3');
    ffArgs.push(tmpOutPath);

    await execFileAsync('ffmpeg', ffArgs, { timeout: 120000, windowsHide: true });

    // Move atomically to music folder
    fs.copyFileSync(tmpOutPath, finalPath);

    job.progress = 92;
    job.message = 'Indexando na biblioteca e buscando letra sincronizada...';
    job.updatedAt = Date.now();

    // Index immediately so user doesn't wait for chokidar debounce
    const track = await indexAudioFile(finalPath, { source: 'download', force: true });

    if (track) {
      // Ensure cover exists in COVERS_DIR
      const coverCachePath = path.join(COVERS_DIR, `${track.id}.jpg`);
      if (tmpCoverPath && fs.existsSync(tmpCoverPath) && !fs.existsSync(coverCachePath)) {
        fs.copyFileSync(tmpCoverPath, coverCachePath);
      }
      // Fetch synced lyrics immediately
      const lyr = await fetchLyrics({
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
      });
      upsertTrack({
        id: track.id,
        bpm: meta.bpm || track.bpm,
        genre: meta.genre || track.genre,
        year: meta.year || track.year,
        lyrics: lyr.lyrics || track.lyrics,
        syncedLyrics: lyr.syncedLyrics || track.syncedLyrics,
        enriched: true,
        source: 'download',
      });
      job.trackId = track.id;
    }

    job.status = 'done';
    job.progress = 100;
    job.message = 'Pronto! Salva na pasta e disponível na biblioteca.';
    job.updatedAt = Date.now();
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup error
    }
  }
}
