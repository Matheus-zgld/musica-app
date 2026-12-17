/**
 * Accent-insensitive, typo-tolerant fuzzy search engine (100% offline!).
 * Supports searching by song title, artist, album, genre, year, Arcana, or file name.
 */

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return 4;

  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function isSubsequence(needle, haystack) {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (needle[i] === haystack[j]) i++;
  }
  return i === needle.length;
}

function scoreField(queryNorm, queryTokens, fieldValue, weight) {
  const fieldNorm = normalizeText(fieldValue);
  if (!fieldNorm) return 0;

  if (fieldNorm === queryNorm) return 120 * weight;
  if (fieldNorm.startsWith(queryNorm)) return 95 * weight;
  if (fieldNorm.includes(queryNorm)) return 75 * weight;

  const words = fieldNorm.split(' ');
  let tokenScore = 0;
  let matchedTokens = 0;

  for (const token of queryTokens) {
    if (!token) continue;
    let bestForToken = 0;
    for (const word of words) {
      if (word === token) {
        bestForToken = Math.max(bestForToken, 55);
      } else if (word.startsWith(token)) {
        bestForToken = Math.max(bestForToken, 44);
      } else if (word.includes(token)) {
        bestForToken = Math.max(bestForToken, 30);
      } else if (token.length >= 3) {
        const dist = levenshtein(token, word.slice(0, Math.max(word.length, token.length)));
        const maxDist = token.length >= 6 ? 2 : 1;
        if (dist <= maxDist) {
          bestForToken = Math.max(bestForToken, dist === 1 ? 26 : 16);
        }
      }
    }
    if (bestForToken === 0 && token.length >= 3 && isSubsequence(token, fieldNorm)) {
      bestForToken = 12;
    }
    if (bestForToken > 0) {
      matchedTokens++;
      tokenScore += bestForToken;
    }
  }

  if (matchedTokens === 0) return 0;
  const coverage = matchedTokens / queryTokens.length;
  return tokenScore * coverage * weight;
}

export function searchLibraryTracks(tracks, query) {
  const queryNorm = normalizeText(query);
  if (!queryNorm) return tracks;

  const tokens = queryNorm.split(' ').filter(Boolean);
  const scored = [];

  for (const track of tracks) {
    const score =
      scoreField(queryNorm, tokens, track.title, 1.8) +
      scoreField(queryNorm, tokens, track.artist, 1.55) +
      scoreField(queryNorm, tokens, track.album, 0.95) +
      scoreField(queryNorm, tokens, track.genre, 0.85) +
      scoreField(queryNorm, tokens, track.year ? String(track.year) : '', 0.6) +
      scoreField(queryNorm, tokens, track.fileName, 0.5);

    if (score >= 16) {
      scored.push({ track, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.track.playCount || 0) - (a.track.playCount || 0));
  return scored.map((s) => s.track);
}

/**
 * Find similar tracks ALREADY in the local/offline library (by artist, genre, BPM, era, and affinity).
 */
export function findSimilarTracks(seedTrack, allTracks, limit = 8) {
  if (!seedTrack) return [];
  const seedArtist = normalizeText(seedTrack.artist);
  const seedGenre = normalizeText(seedTrack.genre);
  const seedAlbum = normalizeText(seedTrack.album);

  const scored = [];
  for (const t of allTracks) {
    if (t.id === seedTrack.id) continue;
    let score = 0;
    const tArtist = normalizeText(t.artist);
    const tGenre = normalizeText(t.genre);
    const tAlbum = normalizeText(t.album);

    if (seedArtist && tArtist && (tArtist === seedArtist || tArtist.includes(seedArtist) || seedArtist.includes(tArtist))) {
      score += 45;
    }
    if (seedGenre && tGenre && (tGenre === seedGenre || tGenre.includes(seedGenre) || seedGenre.includes(tGenre))) {
      score += 32;
    }
    if (seedAlbum && seedAlbum !== 'single' && tAlbum === seedAlbum) {
      score += 18;
    }
    if (seedTrack.bpm && t.bpm) {
      const diff = Math.abs(seedTrack.bpm - t.bpm);
      if (diff <= 15) score += 22;
      else if (diff <= 30) score += 10;
    }
    if (seedTrack.year && t.year) {
      const yDiff = Math.abs(seedTrack.year - t.year);
      if (yDiff <= 3) score += 10;
      else if (yDiff <= 8) score += 5;
    }
    if (t.liked) score += 6;

    if (score > 0) {
      scored.push({ track: t, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.track.playCount || 0) - (a.track.playCount || 0));
  return scored.slice(0, limit).map((s) => s.track);
}
