import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { COVERS_DIR, YT_DLP_PATH } from './config.js';

const execFileAsync = promisify(execFile);

const FETCH_TIMEOUT = 10000;

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'DarkHourMusicApp/1.0 (Personal Music Vault)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadImageToFile(url, destPath) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'DarkHourMusicApp/1.0' },
    });
    if (!res.ok) throw new Error(`Cover HTTP ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 500) throw new Error('Image too small');
    fs.writeFileSync(destPath, buf);
    return destPath;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Search Deezer Public API (free, no key, HD 1000x1000 artwork, BPM, album, preview)
 */
export async function searchDeezer(query, limit = 14) {
  try {
    const data = await fetchJson(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}`
    );
    if (!Array.isArray(data?.data)) return [];
    return data.data.map((item) => ({
      provider: 'deezer',
      providerId: String(item.id),
      title: item.title || item.title_short || 'Unknown',
      artist: item.artist?.name || 'Unknown Artist',
      album: item.album?.title || '',
      duration: Number(item.duration) || 0,
      coverUrl:
        item.album?.cover_xl ||
        item.album?.cover_big ||
        item.album?.cover_medium ||
        item.artist?.picture_xl ||
        null,
      previewUrl: item.preview || null,
      year: null,
      genre: null,
      bpm: null,
      explicit: Boolean(item.explicit_lyrics),
      downloadQuery: `${item.artist?.name || ''} - ${item.title || ''} official audio`,
    }));
  } catch (err) {
    console.warn('[Metadata] Deezer search failed:', err.message);
    return [];
  }
}

/**
 * Fetch detailed Deezer track metadata (BPM, release_date, genre via album)
 */
export async function getDeezerTrackDetails(deezerId) {
  try {
    const item = await fetchJson(`https://api.deezer.com/track/${encodeURIComponent(deezerId)}`);
    let genre = null;
    if (item?.album?.id) {
      try {
        const alb = await fetchJson(`https://api.deezer.com/album/${item.album.id}`);
        genre = alb?.genres?.data?.[0]?.name || null;
      } catch {
        // ignore album genre error
      }
    }
    return {
      title: item.title,
      artist: item.artist?.name,
      album: item.album?.title,
      year: item.release_date ? Number(String(item.release_date).slice(0, 4)) || null : null,
      bpm: item.bpm && item.bpm > 0 ? Math.round(item.bpm) : null,
      genre,
      trackNumber: item.track_position || null,
      coverUrl: item.album?.cover_xl || item.album?.cover_big || null,
    };
  } catch {
    return null;
  }
}

/**
 * Search iTunes API (free, no key, reliable genre + year + 1000px artwork)
 */
export async function searchItunes(query, limit = 12) {
  try {
    const data = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`
    );
    if (!Array.isArray(data?.results)) return [];
    return data.results.map((item) => ({
      provider: 'itunes',
      providerId: String(item.trackId),
      title: item.trackName || 'Unknown',
      artist: item.artistName || 'Unknown Artist',
      album: item.collectionName || '',
      duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
      coverUrl: item.artworkUrl100
        ? item.artworkUrl100.replace('100x100bb', '1000x1000bb')
        : null,
      previewUrl: item.previewUrl || null,
      year: item.releaseDate ? Number(String(item.releaseDate).slice(0, 4)) || null : null,
      genre: item.primaryGenreName || null,
      bpm: null,
      trackNumber: item.trackNumber || null,
      downloadQuery: `${item.artistName || ''} - ${item.trackName || ''} official audio`,
    }));
  } catch (err) {
    console.warn('[Metadata] iTunes search failed:', err.message);
    return [];
  }
}

/**
 * Parse "M:SS" or "H:MM:SS" duration strings into seconds
 */
function parseDurationLabel(label) {
  if (!label) return 0;
  const m = String(label).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
}

function normMatchStr(str) {
  return String(str || '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Search YouTube Music (Songs-only filter) — returns pure studio Art Tracks without MV intros/warnings/outros!
 */
export async function searchYouTubeMusic(query, limit = 12) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250101.01.00',
            hl: 'pt',
            gl: 'BR',
          },
        },
        query: String(query || '').trim(),
        params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D', // Official YouTube Music "Songs" filter
      }),
    });
    if (!res.ok) throw new Error(`YTM HTTP ${res.status}`);
    const data = await res.json();

    const results = [];
    const seen = new Set();

    const walk = (node) => {
      if (!node || typeof node !== 'object' || results.length >= limit) return;
      if (node.musicResponsiveListItemRenderer) {
        const r = node.musicResponsiveListItemRenderer;
        const vid =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (vid && !seen.has(vid)) {
          seen.add(vid);
          const cols = (r.flexColumns || []).map((c) =>
            (c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((x) => x.text).join('').trim()
          );
          const title = cols[0] || '';
          const metaParts = (cols[1] || '')
            .split('•')
            .map((s) => s.trim())
            .filter(Boolean);

          // Extract duration from the last matching M:SS part
          let duration = 0;
          const nonDurParts = [];
          for (const part of metaParts) {
            const d = parseDurationLabel(part);
            if (d > 0) duration = d;
            else if (!/^(música|song|vídeo|video)$/i.test(part)) nonDurParts.push(part);
          }

          const artist = nonDurParts[0] || 'YouTube Music';
          const album = nonDurParts[1] || '';

          const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          let coverUrl = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          if (coverUrl.includes('googleusercontent.com')) {
            coverUrl = coverUrl.replace(/=w\d+-h\d+[^&]*/i, '=w1000-h1000-l90-rj');
          }

          if (title) {
            results.push({
              provider: 'ytmusic',
              providerId: vid,
              title: cleanYouTubeTitle(title),
              rawTitle: title,
              artist: artist.replace(/\s*-\s*Topic$/i, '').trim(),
              album,
              duration,
              coverUrl,
              previewUrl: null,
              year: null,
              genre: null,
              bpm: null,
              youtubeUrl: `https://www.youtube.com/watch?v=${vid}`,
              downloadQuery: `https://www.youtube.com/watch?v=${vid}`,
            });
          }
        }
      }
      for (const val of Object.values(node)) {
        if (results.length >= limit) break;
        walk(val);
      }
    };

    walk(data);
    return results;
  } catch (err) {
    console.warn('[Metadata] YouTube Music search failed:', err.message);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Find the single best clean studio YouTube Music Art Track matching a Deezer/iTunes/Spotify track
 */
export async function findBestYouTubeMusicTrack({ title, artist, duration = 0 }) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle) return null;

  const q = cleanArtist && cleanArtist !== 'Desconhecido' ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
  const candidates = await searchYouTubeMusic(q, 8);
  if (!candidates.length) return null;

  const targetTitle = normMatchStr(cleanTitle);
  const targetArtist = normMatchStr(cleanArtist.split(',')[0]);
  const wantsRemix = /\b(remix|slowed|sped up|nightcore|live|ao vivo|acoustic|acustico|karaoke|instrumental|cover)\b/i.test(cleanTitle);

  let best = null;
  let bestScore = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const cTitle = normMatchStr(c.rawTitle || c.title);
    const cArtist = normMatchStr(c.artist);
    let score = 0;

    // Rank boost (YTM top results are usually exact Art Tracks)
    score += Math.max(0, 14 - i * 2);

    // Title similarity
    if (cTitle === targetTitle) score += 60;
    else if (cTitle.includes(targetTitle) || targetTitle.includes(cTitle)) score += 42;
    else {
      const tWords = targetTitle.split(' ').filter((w) => w.length >= 2);
      const hits = tWords.filter((w) => cTitle.includes(w)).length;
      score += tWords.length ? (hits / tWords.length) * 35 : 0;
    }

    // Artist similarity
    if (targetArtist) {
      if (cArtist === targetArtist || cArtist.includes(targetArtist) || targetArtist.includes(cArtist)) {
        score += 35;
      } else {
        const aWords = targetArtist.split(' ').filter((w) => w.length >= 2);
        const hits = aWords.filter((w) => cArtist.includes(w) || cTitle.includes(w)).length;
        score += aWords.length ? (hits / aWords.length) * 24 : 0;
      }
    }

    // Penalize unwanted edits/covers/live versions unless explicitly requested
    if (!wantsRemix && /\b(slowed|sped up|nightcore|karaoke|8d audio|cover|parody|react|instrumental|live|ao vivo)\b/i.test(c.rawTitle || c.title)) {
      score -= 45;
    }

    // Duration proximity against known studio duration (Deezer/iTunes)
    if (duration > 0 && c.duration > 0) {
      const diff = Math.abs(c.duration - duration);
      if (diff <= 4) score += 28;
      else if (diff <= 12) score += 16;
      else if (diff <= 25) score += 5;
      else if (diff > 45) score -= 35;
    }

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return bestScore >= 48 ? best : null;
}

/**
 * Search YouTube directly via yt-dlp (fallback for unreleased edits, remixes, covers not on YouTube Music)
 */
export async function searchYouTube(query, limit = 10) {
  if (!fs.existsSync(YT_DLP_PATH)) return [];
  try {
    const { stdout } = await execFileAsync(
      YT_DLP_PATH,
      [
        `ytsearch${limit}:${query}`,
        '--dump-json',
        '--flat-playlist',
        '--no-warnings',
        '--skip-download',
      ],
      { timeout: 20000, maxBuffer: 10 * 1024 * 1024 }
    );
    const lines = stdout.trim().split('\n').filter(Boolean);
    const results = [];
    for (const line of lines) {
      try {
        const v = JSON.parse(line);
        if (!v.id) continue;
        // Skip ultra-long videos (> 15 min) unless explicitly searching mixes
        if (v.duration && v.duration > 1200) continue;
        const bestThumb =
          Array.isArray(v.thumbnails) && v.thumbnails.length > 0
            ? v.thumbnails[v.thumbnails.length - 1].url
            : `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
        results.push({
          provider: 'youtube',
          providerId: v.id,
          title: cleanYouTubeTitle(v.title || 'Unknown'),
          rawTitle: v.title || '',
          artist: (v.channel || v.uploader || 'YouTube').replace(/\s*-\s*Topic$/i, ''),
          album: 'YouTube',
          duration: Math.round(Number(v.duration) || 0),
          coverUrl: bestThumb,
          previewUrl: null,
          year: null,
          genre: null,
          bpm: null,
          youtubeUrl: v.webpage_url || `https://www.youtube.com/watch?v=${v.id}`,
          downloadQuery: v.webpage_url || `https://www.youtube.com/watch?v=${v.id}`,
        });
      } catch {
        // ignore malformed json line
      }
    }
    return results;
  } catch (err) {
    console.warn('[Metadata] YouTube search failed:', err.message);
    return [];
  }
}

export function cleanYouTubeTitle(raw) {
  return String(raw || '')
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyrics?|lyric\s*video|hd|4k|hq|audio|visualizer|mv|m\/v|full\s*ver\.?)[\)\]]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse LRC formatted synced lyrics into [{time, text}]
 */
export function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return null;
  const lines = lrcText.split(/\r?\n/);
  const parsed = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)/;
  for (const line of lines) {
    const m = line.match(regex);
    if (!m) continue;
    const mins = parseInt(m[1], 10);
    const secs = parseInt(m[2], 10);
    const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
    const time = mins * 60 + secs + parseInt(msStr, 10) / 1000;
    const text = m[4].trim();
    if (text) parsed.push({ time: Math.round(time * 100) / 100, text });
  }
  return parsed.length > 0 ? parsed.sort((a, b) => a.time - b.time) : null;
}

/**
 * Fetch synced & plain lyrics from LRCLIB (free, no key)
 */
export async function fetchLyrics({ title, artist, album, duration }) {
  try {
    const params = new URLSearchParams();
    if (title) params.set('track_name', title);
    if (artist && artist !== 'Desconhecido' && artist !== 'Unknown Artist') {
      params.set('artist_name', artist);
    }
    const url = `https://lrclib.net/api/search?${params.toString()}`;
    const list = await fetchJson(url);
    if (!Array.isArray(list) || list.length === 0) return { lyrics: null, syncedLyrics: null };

    // Prefer synced lyrics with closest duration
    const scored = list.map((item) => {
      let score = 0;
      if (item.syncedLyrics) score += 20;
      if (item.plainLyrics) score += 5;
      if (duration && item.duration) {
        const diff = Math.abs(item.duration - duration);
        score += Math.max(0, 15 - diff);
      }
      if (album && item.albumName && item.albumName.toLowerCase() === album.toLowerCase()) {
        score += 5;
      }
      return { item, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0].item;
    return {
      lyrics: best.plainLyrics || null,
      syncedLyrics: parseLrc(best.syncedLyrics),
    };
  } catch {
    return { lyrics: null, syncedLyrics: null };
  }
}

/**
 * Unified enricher: fetches missing cover art, genre, album, year, BPM & lyrics for a track
 */
export async function enrichTrackMetadata(track) {
  const query = [track.artist !== 'Desconhecido' ? track.artist : '', track.title]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!query) return null;

  const updates = {};

  // 1. Search iTunes + Deezer in parallel for rich metadata & HD cover
  const [deezerRes, itunesRes] = await Promise.all([
    searchDeezer(query, 3),
    searchItunes(query, 3),
  ]);

  const bestDeezer = deezerRes[0] || null;
  const bestItunes = itunesRes[0] || null;

  let detail = null;
  if (bestDeezer?.providerId) {
    detail = await getDeezerTrackDetails(bestDeezer.providerId);
  }

  const bestArtist = detail?.artist || bestDeezer?.artist || bestItunes?.artist;
  const bestAlbum = detail?.album || bestDeezer?.album || bestItunes?.album;
  const bestGenre = detail?.genre || bestItunes?.genre;
  const bestYear = detail?.year || bestItunes?.year;
  const bestBpm = detail?.bpm || null;
  const bestCoverUrl = detail?.coverUrl || bestDeezer?.coverUrl || bestItunes?.coverUrl;

  if ((!track.artist || track.artist === 'Desconhecido') && bestArtist) updates.artist = bestArtist;
  if ((!track.album || track.album === 'Single' || track.album === 'YouTube') && bestAlbum) updates.album = bestAlbum;
  if (!track.genre && bestGenre) updates.genre = bestGenre;
  if (!track.year && bestYear) updates.year = bestYear;
  if (!track.bpm && bestBpm) updates.bpm = bestBpm;

  // Download HD cover if track has no cover yet
  const coverPath = path.join(COVERS_DIR, `${track.id}.jpg`);
  if (!track.hasCover && bestCoverUrl) {
    try {
      await downloadImageToFile(bestCoverUrl, coverPath);
      updates.hasCover = true;
      updates.coverUrl = `/api/tracks/${track.id}/cover?v=${Date.now()}`;
      updates.coverUpdatedAt = Date.now();
    } catch (err) {
      console.warn('[Enrich] Cover download failed:', err.message);
    }
  }

  // 2. Fetch synced lyrics if missing
  if (!track.syncedLyrics && !track.lyrics) {
    const lyr = await fetchLyrics({
      title: updates.title || track.title,
      artist: updates.artist || track.artist,
      album: updates.album || track.album,
      duration: track.duration,
    });
    if (lyr.lyrics) updates.lyrics = lyr.lyrics;
    if (lyr.syncedLyrics) updates.syncedLyrics = lyr.syncedLyrics;
  }

  updates.enriched = true;
  return updates;
}
