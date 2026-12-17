import { normalizeText } from './fuzzySearch.js';

/**
 * Unbiased Fisher-Yates shuffle.
 */
export function fisherYatesShuffle(items, pinnedFirstId = null) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (pinnedFirstId) {
    const idx = arr.findIndex((t) => t.id === pinnedFirstId);
    if (idx > 0) {
      const [first] = arr.splice(idx, 1);
      arr.unshift(first);
    }
  }
  return arr;
}

/**
 * Spotify-style Smart Shuffle across your downloaded/offline library:
 * - Musical flow: matches genre & BPM proximity to the current song
 * - Anti-repetition: avoids repeating recent tracks or clustering same artist back-to-back
 * - Taste learning: rewards liked tracks & high completion ratio, cools down frequently skipped tracks
 * - Rediscovery bonus: nudges great tracks not heard recently
 * - Stochastic softmax sampling so every session feels fresh!
 */
export function pickNextSmartTrack(pool, currentTrack, recentIds = []) {
  if (!pool || pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const recentSet = new Set(recentIds.slice(-Math.min(18, Math.floor(pool.length * 0.65))));
  const candidates = pool.filter((t) => t.id !== currentTrack?.id);
  const freshCandidates = candidates.filter((t) => !recentSet.has(t.id));
  const activePool = freshCandidates.length > 0 ? freshCandidates : candidates;

  const curArtist = normalizeText(currentTrack?.artist);
  const curGenre = normalizeText(currentTrack?.genre);
  const now = Date.now();

  const scored = activePool.map((track) => {
    let score = 50;

    // 1. User taste & completion rate
    const plays = track.playCount || 0;
    const skips = track.skipCount || 0;
    const totalInteractions = plays + skips;
    const completionRatio = totalInteractions > 0 ? (track.completionSum || plays) / totalInteractions : 0.65;

    if (track.liked) score += 22;
    score += Math.min(18, plays * 2.5);
    score -= Math.min(28, skips * 6);
    score += (completionRatio - 0.5) * 24;

    // 2. Musical flow with current track
    const tArtist = normalizeText(track.artist);
    const tGenre = normalizeText(track.genre);

    if (curGenre && tGenre && (curGenre === tGenre || curGenre.includes(tGenre) || tGenre.includes(curGenre))) {
      score += 18;
    }
    if (currentTrack?.bpm && track.bpm) {
      const bpmDiff = Math.abs(currentTrack.bpm - track.bpm);
      if (bpmDiff <= 14) score += 16;
      else if (bpmDiff <= 28) score += 8;
      else if (bpmDiff > 55) score -= 8;
    }

    // 3. Avoid back-to-back same artist (unless pool is mostly one artist)
    if (curArtist && tArtist && curArtist === tArtist) {
      score -= 22;
    }

    // 4. Rediscovery bonus (songs not heard in > 24h)
    if (!track.lastPlayedAt) {
      score += 8;
    } else {
      const hoursSince = (now - track.lastPlayedAt) / 3600000;
      if (hoursSince > 24) score += Math.min(14, hoursSince / 12);
      else if (hoursSince < 1) score -= 24;
    }

    // 5. Controlled exploration jitter
    score += (Math.random() - 0.5) * 18;

    return { track, score: Math.max(1, score) };
  });

  scored.sort((a, b) => b.score - a.score);

  // Softmax weighted pick among top 6 candidates
  const topK = scored.slice(0, Math.min(6, scored.length));
  const totalWeight = topK.reduce((sum, item) => sum + item.score, 0);
  let r = Math.random() * totalWeight;
  for (const item of topK) {
    r -= item.score;
    if (r <= 0) return item.track;
  }
  return topK[0].track;
}

/**
 * Generate a preview queue of upcoming Smart Shuffle picks.
 */
export function buildSmartQueuePreview(pool, currentTrack, recentIds = [], count = 8) {
  const preview = [];
  const simRecent = [...recentIds];
  let cursor = currentTrack;
  for (let i = 0; i < count; i++) {
    const next = pickNextSmartTrack(pool, cursor, simRecent);
    if (!next || preview.some((p) => p.id === next.id)) break;
    preview.push(next);
    simRecent.push(next.id);
    cursor = next;
  }
  return preview;
}
