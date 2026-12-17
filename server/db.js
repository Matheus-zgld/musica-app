import fs from 'fs';
import crypto from 'crypto';
import { DB_PATH, DEFAULT_MUSIC_DIR } from './config.js';

export const MAJOR_ARCANA = [
  { numeral: '0', name: 'FOOL', jp: '愚者' },
  { numeral: 'I', name: 'MAGICIAN', jp: '魔術師' },
  { numeral: 'II', name: 'PRIESTESS', jp: '女教皇' },
  { numeral: 'III', name: 'EMPRESS', jp: '女帝' },
  { numeral: 'IV', name: 'EMPEROR', jp: '皇帝' },
  { numeral: 'V', name: 'HIEROPHANT', jp: '法王' },
  { numeral: 'VI', name: 'LOVERS', jp: '恋愛' },
  { numeral: 'VII', name: 'CHARIOT', jp: '戦車' },
  { numeral: 'VIII', name: 'JUSTICE', jp: '正義' },
  { numeral: 'IX', name: 'HERMIT', jp: '隠者' },
  { numeral: 'X', name: 'FORTUNE', jp: '運命' },
  { numeral: 'XI', name: 'STRENGTH', jp: '剛毅' },
  { numeral: 'XII', name: 'HANGED MAN', jp: '刑死者' },
  { numeral: 'XIII', name: 'DEATH', jp: '死神' },
  { numeral: 'XIV', name: 'TEMPERANCE', jp: '節制' },
  { numeral: 'XV', name: 'DEVIL', jp: '悪魔' },
  { numeral: 'XVI', name: 'TOWER', jp: '塔' },
  { numeral: 'XVII', name: 'STAR', jp: '星' },
  { numeral: 'XVIII', name: 'MOON', jp: '月' },
  { numeral: 'XIX', name: 'SUN', jp: '太陽' },
  { numeral: 'XX', name: 'JUDGEMENT', jp: '審判' },
  { numeral: 'XXI', name: 'WORLD', jp: '世界' },
];

export function computeArcanaIndex(seedStr) {
  const hash = crypto.createHash('sha1').update(String(seedStr || '0')).digest();
  return hash[0] % MAJOR_ARCANA.length;
}

const DEFAULT_DB = {
  version: 1,
  updatedAt: Date.now(),
  settings: {
    musicDirs: [DEFAULT_MUSIC_DIR],
    downloadDir: DEFAULT_MUSIC_DIR,
    downloadBitrate: 320,
    defaultSyncQuality: 'opus64',
    autoEnrich: true,
  },
  tracks: {},
  playlists: [],
  deletedPlaylistIds: [],
};

let state = loadDb();
let saveTimer = null;

function loadDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_DB,
        ...parsed,
        settings: { ...DEFAULT_DB.settings, ...(parsed.settings || {}) },
        tracks: parsed.tracks || {},
        playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
        deletedPlaylistIds: Array.isArray(parsed.deletedPlaylistIds) ? parsed.deletedPlaylistIds : [],
      };
    }
  } catch (err) {
    console.error('[DB] Failed to load db.json, resetting defaults:', err.message);
  }
  return structuredClone(DEFAULT_DB);
}

export function saveDbNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  state.updatedAt = Date.now();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function scheduleSave() {
  state.updatedAt = Date.now();
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      saveDbNow();
    } catch (err) {
      console.error('[DB] Save error:', err.message);
    }
  }, 250);
}

export function getDb() {
  return state;
}

export function getTracksArray() {
  return Object.values(state.tracks).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export function getTrack(id) {
  return state.tracks[id] || null;
}

export function upsertTrack(track) {
  const existing = state.tracks[track.id];
  state.tracks[track.id] = {
    liked: false,
    playCount: 0,
    skipCount: 0,
    completionSum: 0,
    lastPlayedAt: null,
    lyrics: null,
    syncedLyrics: null,
    bpm: null,
    enriched: false,
    arcanaIndex: computeArcanaIndex(`${track.artist || ''}-${track.title || track.fileName}`),
    ...(existing || {}),
    ...track,
  };
  scheduleSave();
  return state.tracks[track.id];
}

export function removeTrack(id) {
  if (!state.tracks[id]) return false;
  delete state.tracks[id];
  for (const pl of state.playlists) {
    pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
  }
  scheduleSave();
  return true;
}

export function recordTrackPlayEvent(id, { event = 'play', completion = 1 }) {
  const track = state.tracks[id];
  if (!track) return null;
  if (event === 'complete') {
    track.playCount = (track.playCount || 0) + 1;
    track.completionSum = (track.completionSum || 0) + Math.max(0, Math.min(1, completion));
    track.lastPlayedAt = Date.now();
  } else if (event === 'skip') {
    track.skipCount = (track.skipCount || 0) + 1;
    track.completionSum = (track.completionSum || 0) + Math.max(0, Math.min(1, completion));
    track.lastPlayedAt = Date.now();
  } else if (event === 'start') {
    track.lastPlayedAt = Date.now();
  }
  scheduleSave();
  return track;
}

export function getPlaylists() {
  return state.playlists;
}

export function createPlaylist({ name, description = '', trackIds = [], arcanaIndex }) {
  const id = `pl-${crypto.randomBytes(5).toString('hex')}`;
  const playlist = {
    id,
    name: String(name || 'Nova Playlist').trim(),
    description: String(description || '').trim(),
    arcanaIndex: typeof arcanaIndex === 'number' ? arcanaIndex % MAJOR_ARCANA.length : computeArcanaIndex(name + Date.now()),
    trackIds: Array.from(new Set(trackIds)),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.playlists.push(playlist);
  scheduleSave();
  return playlist;
}

export function updatePlaylist(id, patch) {
  const pl = state.playlists.find((p) => p.id === id);
  if (!pl) return null;
  if (typeof patch.name === 'string') pl.name = patch.name.trim() || pl.name;
  if (typeof patch.description === 'string') pl.description = patch.description.trim();
  if (typeof patch.arcanaIndex === 'number') pl.arcanaIndex = patch.arcanaIndex % MAJOR_ARCANA.length;
  if (Array.isArray(patch.trackIds)) pl.trackIds = Array.from(new Set(patch.trackIds));
  pl.updatedAt = Date.now();
  scheduleSave();
  return pl;
}

export function deletePlaylist(id) {
  const idx = state.playlists.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  state.playlists.splice(idx, 1);
  if (!Array.isArray(state.deletedPlaylistIds)) state.deletedPlaylistIds = [];
  if (!state.deletedPlaylistIds.includes(id)) {
    state.deletedPlaylistIds.push(id);
  }
  saveDbNow();
  return true;
}

export function updateSettings(patch) {
  state.settings = {
    ...state.settings,
    ...patch,
  };
  scheduleSave();
  return state.settings;
}
