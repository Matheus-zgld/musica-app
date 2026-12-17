const DB_NAME = 'dark-hour-offline-vault';
const DB_VERSION = 1;

let dbPromise = null;

function openVaultDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('tracks')) {
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audioBlobs')) {
        db.createObjectStore('audioBlobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('coverBlobs')) {
        db.createObjectStore('coverBlobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGetAll(storeName) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClear(storeName) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAllKeys(storeName) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAllKeys();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Request persistent browser storage so phone OS doesn't evict offline songs.
 */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Auto-detect best ultra-compact codec supported by this phone browser.
 * Android/Chrome -> Opus (.webm) ~1.2-1.6MB/song; iOS Safari -> AAC (.m4a) ~1.5MB/song.
 */
export function supportsOpusWebm() {
  try {
    const a = document.createElement('audio');
    return Boolean(a.canPlayType('audio/webm; codecs="opus"'));
  } catch {
    return false;
  }
}

export function resolveEffectiveQuality(requestedQuality = 'opus64') {
  if (requestedQuality === 'original') return 'original';
  if (requestedQuality.startsWith('opus') && !supportsOpusWebm()) {
    return requestedQuality === 'opus96' ? 'aac96' : 'aac64';
  }
  return requestedQuality;
}

export async function saveTracksToVault(tracks) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tracks', 'readwrite');
    const store = tx.objectStore('tracks');
    store.clear();
    for (const t of tracks) {
      store.put(t);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateTrackInVault(track) {
  await idbPut('tracks', track);
}

export async function loadTracksFromVault() {
  const list = await idbGetAll('tracks');
  return list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export async function savePlaylistsToVault(playlists) {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('playlists', 'readwrite');
    const store = tx.objectStore('playlists');
    store.clear();
    for (const p of playlists) {
      store.put(p);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPlaylistsFromVault() {
  return idbGetAll('playlists');
}

export async function getMeta(key, fallback = null) {
  const rec = await idbGet('meta', key);
  return rec ? rec.value : fallback;
}

export async function setMeta(key, value) {
  await idbPut('meta', { key, value });
}

export async function getSyncedAudioIds() {
  const keys = await idbGetAllKeys('audioBlobs');
  return new Set(keys);
}

export async function getSyncedAudioMtimes() {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('audioBlobs', 'readonly');
    const store = tx.objectStore('audioBlobs');
    const map = new Map();
    const req = store.openCursor();
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        map.set(cursor.key, Number(cursor.value?.mtimeMs || 0));
        cursor.continue();
      } else {
        resolve(map);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getAudioBlobRecord(trackId) {
  return idbGet('audioBlobs', trackId);
}

export async function getCoverBlobRecord(trackId) {
  return idbGet('coverBlobs', trackId);
}

export async function removeAudioFromVault(trackId) {
  await idbDelete('audioBlobs', trackId);
}

export async function clearAllAudioBlobs() {
  await idbClear('audioBlobs');
}

export async function getVaultStorageStats() {
  const db = await openVaultDb();
  const audioSizes = await new Promise((resolve, reject) => {
    const tx = db.transaction('audioBlobs', 'readonly');
    const store = tx.objectStore('audioBlobs');
    let bytes = 0;
    let count = 0;
    const req = store.openCursor();
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        bytes += cursor.value.size || cursor.value.blob?.size || 0;
        count++;
        cursor.continue();
      } else {
        resolve({ bytes, count });
      }
    };
    req.onerror = () => reject(req.error);
  });

  const coverSizes = await new Promise((resolve, reject) => {
    const tx = db.transaction('coverBlobs', 'readonly');
    const store = tx.objectStore('coverBlobs');
    let bytes = 0;
    const req = store.openCursor();
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        bytes += cursor.value.blob?.size || 0;
        cursor.continue();
      } else {
        resolve(bytes);
      }
    };
    req.onerror = () => reject(req.error);
  });

  let quota = null;
  let browserUsage = null;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      quota = est.quota || null;
      browserUsage = est.usage || null;
    }
  } catch {
    // ignore
  }

  return {
    audioBytes: audioSizes.bytes,
    coverBytes: coverSizes,
    totalVaultBytes: audioSizes.bytes + coverSizes,
    syncedTracksCount: audioSizes.count,
    quota,
    browserUsage,
  };
}

/**
 * Sync a single track (compressed audio + HD cover art) from PC server into phone's IndexedDB vault.
 */
export async function syncTrackOffline(track, quality = 'opus64', apiBase = '') {
  const effectiveQuality = resolveEffectiveQuality(quality);
  const streamUrl = `${apiBase}/api/tracks/${encodeURIComponent(track.id)}/stream?quality=${encodeURIComponent(effectiveQuality)}`;

  const audioRes = await fetch(streamUrl);
  if (!audioRes.ok) {
    throw new Error(`Falha ao baixar áudio (${audioRes.status})`);
  }
  const audioBlob = await audioRes.blob();
  await idbPut('audioBlobs', {
    id: track.id,
    blob: audioBlob,
    mime: audioBlob.type || 'audio/webm',
    size: audioBlob.size,
    quality: effectiveQuality,
    mtimeMs: track.mtimeMs || Date.now(),
    syncedAt: Date.now(),
  });

  // Also cache cover art offline so Tarot Card displays artwork even in Airplane Mode!
  if (track.hasCover && track.coverUrl) {
    try {
      const existingCover = await idbGet('coverBlobs', track.id);
      if (!existingCover || existingCover.coverUpdatedAt !== track.coverUpdatedAt) {
        const covRes = await fetch(`${apiBase}${track.coverUrl}`);
        if (covRes.ok) {
          const coverBlob = await covRes.blob();
          await idbPut('coverBlobs', {
            id: track.id,
            blob: coverBlob,
            coverUpdatedAt: track.coverUpdatedAt || 0,
          });
        }
      }
    } catch {
      // ignore cover sync error
    }
  }

  return { size: audioBlob.size, quality: effectiveQuality };
}

/**
 * Cache cover art lazily when browsing online so covers survive offline.
 */
export async function ensureCoverCached(track, apiBase = '') {
  if (!track?.hasCover || !track.coverUrl) return null;
  const existing = await idbGet('coverBlobs', track.id);
  if (existing?.blob) return existing.blob;
  try {
    const res = await fetch(`${apiBase}${track.coverUrl}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    await idbPut('coverBlobs', {
      id: track.id,
      blob,
      coverUpdatedAt: track.coverUpdatedAt || 0,
    });
    return blob;
  } catch {
    return null;
  }
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
