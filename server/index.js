import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import QRCode from 'qrcode';
import { PORT, DIST_DIR, COVERS_DIR, getLanAddresses } from './config.js';
import {
  getDb,
  getTracksArray,
  getTrack,
  upsertTrack,
  removeTrack,
  recordTrackPlayEvent,
  getPlaylists,
  createPlaylist,
  updatePlaylist,
  deletePlaylist,
  updateSettings,
  MAJOR_ARCANA,
} from './db.js';
import { scanAllMusicDirs, restartWatcher, enqueueEnrichment } from './scanner.js';
import { searchDeezer, searchItunes, searchYouTube, searchYouTubeMusic, enrichTrackMetadata } from './metadata.js';
import { startDownloadJob, getDownloadJobs, getDownloadJob } from './downloader.js';
import { getPlayableFile, streamFileWithRange } from './transcoder.js';
import { startQuickTunnel, stopQuickTunnel, getTunnelInfo } from './tunnel.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Health & network info (Automatic HTTPS Tunnel + LAN URL + QR Code for mobile phone!)
app.get('/api/health', async (req, res) => {
  const db = getDb();
  const tracks = getTracksArray();
  const lan = getLanAddresses();
  const primaryIp = lan[0]?.address || '127.0.0.1';
  const lanUrl = `http://${primaryIp}:${PORT}`;
  const tunnel = getTunnelInfo();
  const mobileUrl = tunnel.publicUrl || lanUrl;
  let qrDataUrl = null;
  try {
    qrDataUrl = await QRCode.toDataURL(mobileUrl, {
      margin: 1,
      width: 280,
      color: { dark: '#03123d', light: '#FFFFFF' },
    });
  } catch {
    // ignore
  }
  const totalBytes = tracks.reduce((sum, t) => sum + (t.fileSize || 0), 0);

  res.json({
    ok: true,
    app: 'musica.',
    version: '2.0.0',
    port: PORT,
    mobileUrl,
    publicUrl: tunnel.publicUrl,
    tunnelStatus: tunnel.status,
    lanUrl,
    lanAddresses: lan,
    qrDataUrl,
    trackCount: tracks.length,
    playlistCount: db.playlists.length,
    totalPcBytes: totalBytes,
    settings: db.settings,
    updatedAt: db.updatedAt,
  });
});

// Full library snapshot for client + offline delta sync
app.get('/api/library', (req, res) => {
  const db = getDb();
  res.json({
    updatedAt: db.updatedAt,
    tracks: getTracksArray(),
    playlists: getPlaylists(),
    settings: db.settings,
    arcana: MAJOR_ARCANA,
  });
});

// Force rescan PC music folders
app.post('/api/library/scan', async (req, res) => {
  try {
    const force = Boolean(req.body?.force);
    const result = await scanAllMusicDirs({ force });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Enrich all tracks missing artwork / genre / lyrics
app.post('/api/library/enrich-all', (req, res) => {
  const tracks = getTracksArray();
  let queued = 0;
  for (const t of tracks) {
    if (!t.hasCover || !t.genre || (!t.lyrics && !t.syncedLyrics)) {
      enqueueEnrichment(t.id);
      queued++;
    }
  }
  res.json({ ok: true, queued });
});

// Stream track (original or ultra-compact Opus/AAC for offline phone sync!)
app.get('/api/tracks/:id/stream', async (req, res) => {
  try {
    const track = getTrack(req.params.id);
    if (!track || !fs.existsSync(track.filePath)) {
      return res.status(404).json({ error: 'Música não encontrada no PC' });
    }
    const quality = String(req.query.quality || 'original');
    const playable = await getPlayableFile(track, quality);
    streamFileWithRange(req, res, playable.filePath, playable.mime);
  } catch (err) {
    console.error('[Stream] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Track cover art JPEG
app.get('/api/tracks/:id/cover', (req, res) => {
  const coverPath = path.join(COVERS_DIR, `${req.params.id}.jpg`);
  if (!fs.existsSync(coverPath)) {
    return res.status(404).end();
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=2592000');
  fs.createReadStream(coverPath).pipe(res);
});

// Enrich single track metadata + HD cover + synced lyrics
app.post('/api/tracks/:id/enrich', async (req, res) => {
  try {
    const track = getTrack(req.params.id);
    if (!track) return res.status(404).json({ error: 'Música não encontrada' });
    const updates = await enrichTrackMetadata(track);
    const updated = updates ? upsertTrack({ id: track.id, ...updates }) : track;
    res.json({ ok: true, track: updated });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Update track metadata, liked status, or play/skip telemetry
app.patch('/api/tracks/:id', (req, res) => {
  const track = getTrack(req.params.id);
  if (!track) return res.status(404).json({ error: 'Música não encontrada' });

  const body = req.body || {};
  if (body.playEvent) {
    const updated = recordTrackPlayEvent(track.id, {
      event: body.playEvent,
      completion: Number(body.completion ?? 1),
    });
    return res.json({ ok: true, track: updated });
  }

  const allowed = ['title', 'artist', 'album', 'genre', 'year', 'bpm', 'liked', 'arcanaIndex'];
  const patch = { id: track.id };
  for (const key of allowed) {
    if (key in body) patch[key] = body[key];
  }
  const updated = upsertTrack(patch);
  res.json({ ok: true, track: updated });
});

// Delete track from PC disk & library
app.delete('/api/tracks/:id', (req, res) => {
  const track = getTrack(req.params.id);
  if (!track) return res.status(404).json({ error: 'Música não encontrada' });
  const deleteFile = req.query.deleteFile === 'true';
  if (deleteFile && fs.existsSync(track.filePath)) {
    try {
      fs.unlinkSync(track.filePath);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }
  removeTrack(track.id);
  res.json({ ok: true });
});

// Playlists CRUD
app.get('/api/playlists', (req, res) => {
  res.json({ playlists: getPlaylists() });
});

app.post('/api/playlists', (req, res) => {
  const pl = createPlaylist(req.body || {});
  res.status(201).json({ ok: true, playlist: pl });
});

app.patch('/api/playlists/:id', (req, res) => {
  const pl = updatePlaylist(req.params.id, req.body || {});
  if (!pl) return res.status(404).json({ error: 'Playlist não encontrada' });
  res.json({ ok: true, playlist: pl });
});

app.delete('/api/playlists/:id', (req, res) => {
  const ok = deletePlaylist(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Playlist não encontrada' });
  res.json({ ok: true });
});

// Sync offline state from phone back to PC (likes, playlists, play counts)
app.post('/api/sync/state', (req, res) => {
  const { trackStats, playlists } = req.body || {};
  if (trackStats && typeof trackStats === 'object') {
    for (const [id, st] of Object.entries(trackStats)) {
      const t = getTrack(id);
      if (!t) continue;
      upsertTrack({
        id,
        liked: typeof st.liked === 'boolean' ? st.liked : t.liked,
        playCount: Math.max(t.playCount || 0, st.playCount || 0),
        skipCount: Math.max(t.skipCount || 0, st.skipCount || 0),
        completionSum: Math.max(t.completionSum || 0, st.completionSum || 0),
        lastPlayedAt: Math.max(t.lastPlayedAt || 0, st.lastPlayedAt || 0) || null,
      });
    }
  }
  if (Array.isArray(playlists)) {
    const existing = getPlaylists();
    const deletedSet = new Set(getDb().deletedPlaylistIds || []);
    for (const pl of playlists) {
      if (deletedSet.has(pl.id)) continue;
      const match = existing.find((p) => p.id === pl.id);
      if (match) {
        if ((pl.updatedAt || 0) > (match.updatedAt || 0)) {
          updatePlaylist(pl.id, pl);
        }
      } else if (pl.offlineCreated && pl.name) {
        createPlaylist(pl);
      }
    }
  }
  res.json({
    ok: true,
    tracks: getTracksArray(),
    playlists: getPlaylists(),
    updatedAt: getDb().updatedAt,
  });
});

// Music API Search (Deezer + YouTube Music Studio Songs + iTunes, with YouTube fallback)
app.get('/api/discover/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const source = String(req.query.source || 'all');
    if (!q) return res.json({ results: [] });

    const tasks = [];
    if (source === 'all' || source === 'deezer') tasks.push(searchDeezer(q, 10));
    if (source === 'all' || source === 'ytmusic' || source === 'youtube') tasks.push(searchYouTubeMusic(q, 10));
    if (source === 'all' || source === 'itunes') tasks.push(searchItunes(q, 6));

    const groups = await Promise.all(tasks);
    // Only fall back to regular YouTube (videos) if YouTube Music + Deezer returned almost nothing (e.g. niche fan edits)
    const totalHits = groups.reduce((acc, g) => acc + g.length, 0);
    if (totalHits < 3 && (source === 'all' || source === 'youtube')) {
      groups.push(await searchYouTube(q, 6));
    }

    const merged = [];
    const seen = new Set();

    const localTracks = getTracksArray();
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    for (const list of groups) {
      for (const item of list) {
        const key = `${item.provider === 'youtube' ? 'yt:' + item.providerId : norm(item.artist + '::' + item.title)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const matchLocal = localTracks.find(
          (lt) => norm(lt.title) === norm(item.title) && (!item.artist || norm(lt.artist).includes(norm(item.artist).slice(0, 6)))
        );
        merged.push({
          ...item,
          alreadyInLibrary: Boolean(matchLocal),
          localTrackId: matchLocal?.id || null,
        });
      }
    }

    res.json({ ok: true, query: q, results: merged });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, results: [] });
  }
});

// Download music from search result OR direct URL into PC folder
app.post('/api/discover/download', (req, res) => {
  try {
    const job = startDownloadJob(req.body || {});
    res.status(202).json({ ok: true, job });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/downloads', (req, res) => {
  res.json({ jobs: getDownloadJobs() });
});

app.get('/api/downloads/:id', (req, res) => {
  const job = getDownloadJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job não encontrado' });
  res.json({ job });
});

// Settings (PC music folders, download folder, bitrate, default sync quality)
app.get('/api/settings', (req, res) => {
  res.json({ settings: getDb().settings });
});

app.patch('/api/settings', async (req, res) => {
  try {
    const patch = req.body || {};
    const cleanPatch = {};
    if (Array.isArray(patch.musicDirs)) {
      const validDirs = patch.musicDirs
        .map((d) => String(d).trim())
        .filter(Boolean)
        .map((d) => path.resolve(d));
      if (validDirs.length > 0) {
        for (const d of validDirs) fs.mkdirSync(d, { recursive: true });
        cleanPatch.musicDirs = Array.from(new Set(validDirs));
      }
    }
    if (typeof patch.downloadDir === 'string' && patch.downloadDir.trim()) {
      const resolved = path.resolve(patch.downloadDir.trim());
      fs.mkdirSync(resolved, { recursive: true });
      cleanPatch.downloadDir = resolved;
      const dirs = cleanPatch.musicDirs || getDb().settings.musicDirs;
      if (!dirs.includes(resolved)) {
        cleanPatch.musicDirs = [...dirs, resolved];
      }
    }
    if (patch.downloadBitrate) cleanPatch.downloadBitrate = Number(patch.downloadBitrate);
    if (patch.defaultSyncQuality) cleanPatch.defaultSyncQuality = String(patch.defaultSyncQuality);
    if (typeof patch.autoEnrich === 'boolean') cleanPatch.autoEnrich = patch.autoEnrich;

    const settings = updateSettings(cleanPatch);
    if (cleanPatch.musicDirs) {
      await restartWatcher();
      await scanAllMusicDirs();
    }
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Serve built PWA frontend (no-cache on manifest/sw/index so app name & updates apply immediately!)
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('manifest.webmanifest') ||
          filePath.endsWith('sw.js') ||
          filePath.endsWith('index.html')
        ) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Start server & initial scan
async function boot() {
  await scanAllMusicDirs();
  await restartWatcher();

  app.listen(PORT, '0.0.0.0', () => {
    const lan = getLanAddresses();
    const ip = lan[0]?.address || '127.0.0.1';
    console.log('');
    console.log('=======================================================');
    console.log('   musica.');
    console.log('=======================================================');
    console.log(`   PC Local     : http://localhost:${PORT}`);
    console.log(`   Celular LAN  : http://${ip}:${PORT}`);
    console.log(`   Pasta PC     : ${getDb().settings.musicDirs.join(', ')}`);
    console.log(`   Faixas       : ${getTracksArray().length}`);
    startQuickTunnel();
    console.log('=======================================================');
  });

  process.on('SIGINT', () => {
    stopQuickTunnel();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    stopQuickTunnel();
    process.exit(0);
  });
}

boot().catch((err) => {
  console.error('[Server] Fatal boot error:', err);
  process.exit(1);
});
