import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import chokidar from 'chokidar';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS, COVERS_DIR } from './config.js';
import { getDb, getTrack, upsertTrack, removeTrack, computeArcanaIndex } from './db.js';
import { enrichTrackMetadata, cleanYouTubeTitle } from './metadata.js';

let watcher = null;
const enrichQueue = [];
let enrichRunning = false;

export function makeTrackId(filePath) {
  const normalized = path.resolve(filePath).toLowerCase();
  return crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 16);
}

function parseFilenameFallback(fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = cleanYouTubeTitle(base).replace(/^\d{1,3}[\.\-\s]+/, '').trim();
  const dashMatch = cleaned.match(/^(.+?)\s[-–—]\s(.+)$/);
  if (dashMatch) {
    return {
      artist: dashMatch[1].trim(),
      title: dashMatch[2].trim(),
    };
  }
  return {
    artist: 'Desconhecido',
    title: cleaned || base,
  };
}

export async function indexAudioFile(filePath, { source = 'local', force = false } = {}) {
  try {
    const ext = path.extname(filePath).toLowerCase();
    if (!AUDIO_EXTENSIONS.has(ext)) return null;
    if (!fs.existsSync(filePath)) return null;

    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 4096) return null;

    const id = makeTrackId(filePath);
    const existing = getTrack(id);
    if (!force && existing && existing.mtimeMs === stat.mtimeMs && existing.fileSize === stat.size) {
      return existing;
    }

    let meta = null;
    try {
      meta = await parseFile(filePath, { duration: true, skipCovers: false });
    } catch (err) {
      console.warn(`[Scanner] music-metadata failed for ${path.basename(filePath)}:`, err.message);
    }

    const fallback = parseFilenameFallback(path.basename(filePath));
    const common = meta?.common || {};
    const format = meta?.format || {};

    const title = (common.title || fallback.title || path.basename(filePath, ext)).trim();
    const artist = (
      common.artist ||
      (Array.isArray(common.artists) && common.artists.join(', ')) ||
      fallback.artist ||
      'Desconhecido'
    ).trim();
    const album = (common.album || 'Single').trim();
    const albumArtist = (common.albumartist || artist).trim();
    const year = common.year || (common.date ? Number(String(common.date).slice(0, 4)) || null : null);
    const genre = Array.isArray(common.genre) && common.genre.length > 0 ? common.genre[0] : null;
    const trackNumber = common.track?.no || null;
    const bpm = common.bpm ? Math.round(common.bpm) : null;
    const duration = Math.round(format.duration || 0);
    const bitrate = format.bitrate ? Math.round(format.bitrate / 1000) : null;
    const sampleRate = format.sampleRate || null;
    const codec = (format.codec || ext.slice(1).toUpperCase()).trim();

    // Extract embedded cover art if present
    const coverPath = path.join(COVERS_DIR, `${id}.jpg`);
    let hasCover = fs.existsSync(coverPath);
    if (Array.isArray(common.picture) && common.picture.length > 0) {
      const pic = common.picture[0];
      if (pic?.data && pic.data.length > 500) {
        fs.writeFileSync(coverPath, Buffer.from(pic.data));
        hasCover = true;
      }
    }

    const db = getDb();
    const rootMatch = db.settings.musicDirs.find((d) =>
      path.resolve(filePath).toLowerCase().startsWith(path.resolve(d).toLowerCase())
    );
    const relativePath = rootMatch ? path.relative(rootMatch, filePath) : path.basename(filePath);

    const saved = upsertTrack({
      id,
      filePath: path.resolve(filePath),
      relativePath,
      fileName: path.basename(filePath),
      fileSize: stat.size,
      mtimeMs: stat.mtimeMs,
      addedAt: existing?.addedAt || Math.round(stat.birthtimeMs || stat.mtimeMs || Date.now()),
      title,
      artist,
      album,
      albumArtist,
      year,
      genre,
      trackNumber,
      bpm: bpm || existing?.bpm || null,
      duration,
      bitrate,
      sampleRate,
      codec,
      hasCover,
      coverUrl: hasCover ? `/api/tracks/${id}/cover?v=${Math.round(stat.mtimeMs)}` : null,
      arcanaIndex: existing?.arcanaIndex ?? computeArcanaIndex(`${artist}-${title}`),
      source: existing?.source || source,
    });

    // Enqueue background metadata/cover/lyrics enrichment if needed
    if (db.settings.autoEnrich && (!saved.hasCover || !saved.genre || (!saved.lyrics && !saved.syncedLyrics)) && !saved.enriched) {
      enqueueEnrichment(id);
    }

    return saved;
  } catch (err) {
    console.error(`[Scanner] Error indexing ${filePath}:`, err.message);
    return null;
  }
}

export function enqueueEnrichment(trackId) {
  if (!enrichQueue.includes(trackId)) {
    enrichQueue.push(trackId);
  }
  if (!enrichRunning) {
    processEnrichQueue();
  }
}

async function processEnrichQueue() {
  enrichRunning = true;
  while (enrichQueue.length > 0) {
    const id = enrichQueue.shift();
    const track = getTrack(id);
    if (!track) continue;
    try {
      const updates = await enrichTrackMetadata(track);
      if (updates) {
        upsertTrack({ id, ...updates });
      }
    } catch (err) {
      console.warn(`[Enrich] Failed for ${track.title}:`, err.message);
    }
    // Gentle rate-limit spacing
    await new Promise((r) => setTimeout(r, 350));
  }
  enrichRunning = false;
}

function walkDirRecursive(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
        walkDirRecursive(full, out);
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        out.push(full);
      }
    }
  }
  return out;
}

export async function scanAllMusicDirs({ force = false } = {}) {
  const db = getDb();
  const dirs = Array.isArray(db.settings.musicDirs) ? db.settings.musicDirs : [];
  const foundFiles = new Set();

  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
    const files = walkDirRecursive(dir);
    for (const f of files) {
      foundFiles.add(path.resolve(f).toLowerCase());
      await indexAudioFile(f, { force });
    }
  }

  // Prune tracks whose files were deleted from disk
  let removedCount = 0;
  for (const track of Object.values(db.tracks)) {
    const key = path.resolve(track.filePath).toLowerCase();
    if (!foundFiles.has(key) || !fs.existsSync(track.filePath)) {
      removeTrack(track.id);
      removedCount++;
    }
  }

  return {
    scannedFiles: foundFiles.size,
    removedCount,
    totalTracks: Object.keys(db.tracks).length,
  };
}

export async function restartWatcher() {
  if (watcher) {
    await watcher.close();
    watcher = null;
  }
  const db = getDb();
  const dirs = (db.settings.musicDirs || []).filter((d) => {
    try {
      fs.mkdirSync(d, { recursive: true });
      return true;
    } catch {
      return false;
    }
  });
  if (dirs.length === 0) return;

  watcher = chokidar.watch(dirs, {
    ignoreInitial: true,
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: 1200,
      pollInterval: 200,
    },
  });

  watcher.on('add', (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (AUDIO_EXTENSIONS.has(ext)) {
      console.log('[Watcher] New audio file detected:', path.basename(filePath));
      indexAudioFile(filePath);
    }
  });

  watcher.on('change', (filePath) => {
    const ext = path.extname(filePath).toLowerCase();
    if (AUDIO_EXTENSIONS.has(ext)) {
      indexAudioFile(filePath, { force: true });
    }
  });

  watcher.on('unlink', (filePath) => {
    const id = makeTrackId(filePath);
    if (getTrack(id)) {
      console.log('[Watcher] Audio file removed:', path.basename(filePath));
      removeTrack(id);
    }
  });
}
