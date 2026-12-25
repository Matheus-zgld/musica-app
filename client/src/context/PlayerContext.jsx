import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  saveTracksToVault,
  loadTracksFromVault,
  savePlaylistsToVault,
  loadPlaylistsFromVault,
  updateTrackInVault,
  getSyncedAudioIds,
  getSyncedAudioMtimes,
  getAudioBlobRecord,
  getCoverBlobRecord,
  syncTrackOffline,
  removeAudioFromVault,
  clearAllAudioBlobs,
  getMeta,
  setMeta,
  requestPersistentStorage,
  ensureCoverCached,
} from '../lib/offlineVault.js';
import { fisherYatesShuffle, pickNextSmartTrack, buildSmartQueuePreview } from '../lib/smartShuffle.js';
import { playP3Tick, playP3Confirm, playP3CutIn, setUiSfxEnabled } from '../lib/p3Audio.js';

const PlayerContext = createContext(null);
const PlaybackTimeContext = createContext({ currentTime: 0, duration: 0 });

const EQ_FREQUENCIES = [60, 230, 910, 3600, 12000];
const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  persona: [3.5, 1.5, 0.5, 2.5, 3.5],
  bass: [6, 3.5, 0, 1, 1.5],
  vocal: [-1.5, 1, 4, 3, 1],
  night: [2, 0.5, -1, 1.5, 3],
};

export function PlayerProvider({ children }) {
  const [tracks, setTracks] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [serverInfo, setServerInfo] = useState(null);
  const [isOnlinePc, setIsOnlinePc] = useState(false);
  const [syncedIds, setSyncedIds] = useState(new Set());
  const [sfxEnabled, setSfxEnabledState] = useState(true);

  // Unified Download Jobs
  const [downloadJobs, setDownloadJobs] = useState([]);

  // Playback State
  const [currentTrackId, setCurrentTrackId] = useState(null);
  const [activeSourceKey, setActiveSourceKey] = useState('all'); // 'all' | 'liked' | 'most' | 'playlist:<id>' | 'search'
  const [queueIds, setQueueIds] = useState([]);
  const [manualNextIds, setManualNextIds] = useState([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [shuffleMode, setShuffleMode] = useState('off'); // 'off' | 'normal' | 'smart'
  const [loopMode, setLoopMode] = useState('all'); // 'off' | 'all' | 'one'
  const [eqGains, setEqGains] = useState(EQ_PRESETS.flat);
  const [eqPreset, setEqPreset] = useState('flat');

  // Cached Cover ObjectURLs (work 100% offline!)
  const [coverUrls, setCoverUrls] = useState({});

  // Persona 3 Cut-in Toast
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const audioRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const analyserModeRef = useRef('none'); // 'none' | 'tap' (native Bluetooth-safe) | 'eq' (full WebAudio EQ)
  const tapStreamRef = useRef(null);
  const eqFiltersRef = useRef([]);
  const activeObjectUrlRef = useRef(null);
  const recentPlayedRef = useRef([]);
  const nextTrackRef = useRef(null);
  const prevTrackRef = useRef(null);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const currentTrackRef = useRef(null);
  const currentTimeRef = useRef(0);
  const lastSavedTimeAtRef = useRef(0);
  const lastServerSigRef = useRef('');
  const silentSyncingRef = useRef(false);
  const completedJobIdsRef = useRef(new Set());
  const wasPlayingBeforePreviewRef = useRef(false);
  const playTrackRef = useRef(null);
  const resumeFromMediaSessionRef = useRef(null);

  const currentTrack = tracks.find((t) => t.id === currentTrackId) || null;
  currentTrackRef.current = currentTrack;

  const syncMediaSessionPosition = useCallback((audioEl) => {
    const audio = audioEl || audioRef.current;
    if (!audio || !('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    const dur = Number(audio.duration);
    if (!isFinite(dur) || dur <= 0) return;
    const pos = Math.max(0, Math.min(dur, Number(audio.currentTime) || 0));
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: audio.playbackRate || 1,
        position: pos,
      });
    } catch {
      // ignore unsupported position state
    }
  }, []);

  const updateMediaSessionMetadata = useCallback(
    (track) => {
      if (!track || !('mediaSession' in navigator)) return;
      const cov = coverUrls[track.id] || (track.hasCover && isOnlinePc ? track.coverUrl : null);
      const artwork = [];
      if (cov) artwork.push({ src: cov, sizes: '512x512', type: 'image/jpeg' });
      artwork.push({ src: '/icons/icon-512.png?v=mlogo5', sizes: '512x512', type: 'image/png' });
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title || 'Faixa',
          artist: track.artist || 'Desconhecido',
          album: track.album || 'musica.',
          artwork,
        });
      } catch {
        // ignore
      }
    },
    [coverUrls, isOnlinePc]
  );

  const showToast = useCallback((title, subtitle = '', { cutIn = false } = {}) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), title, subtitle, cutIn });
    if (cutIn) playP3CutIn();
    toastTimerRef.current = setTimeout(() => setToast(null), cutIn ? 3400 : 2200);
  }, []);

  const refreshSyncedIds = useCallback(async () => {
    try {
      const ids = await getSyncedAudioIds();
      setSyncedIds(ids);
      return ids;
    } catch {
      return new Set();
    }
  }, []);

  // Load cover URL (offline blob first -> server fallback + cache)
  const loadCoverForTrack = useCallback(
    async (track) => {
      if (!track?.hasCover) return null;
      if (coverUrls[track.id]) return coverUrls[track.id];
      const rec = await getCoverBlobRecord(track.id);
      if (rec?.blob) {
        const objUrl = URL.createObjectURL(rec.blob);
        setCoverUrls((prev) => ({ ...prev, [track.id]: objUrl }));
        return objUrl;
      }
      if (isOnlinePc && track.coverUrl) {
        const blob = await ensureCoverCached(track);
        if (blob) {
          const objUrl = URL.createObjectURL(blob);
          setCoverUrls((prev) => ({ ...prev, [track.id]: objUrl }));
          return objUrl;
        }
        return track.coverUrl;
      }
      return null;
    },
    [coverUrls, isOnlinePc]
  );

  // Silent automatic background sync so EVERY downloaded song works offline with zero manual steps!
  const runSilentAutoSync = useCallback(
    async (trackList) => {
      if (silentSyncingRef.current || !trackList?.length) return;
      silentSyncingRef.current = true;
      let newlySynced = 0;
      try {
        const existingMtimes = await getSyncedAudioMtimes();
        const missingOrUpdated = trackList.filter((t) => {
          if (!existingMtimes.has(t.id)) return true;
          const cachedMtime = existingMtimes.get(t.id) || 0;
          const serverMtime = Number(t.mtimeMs || 0);
          return serverMtime > 0 && Math.abs(serverMtime - cachedMtime) > 2000;
        });
        let pendingSyncedBatch = [];
        for (const t of missingOrUpdated) {
          try {
            await syncTrackOffline(t, 'opus64');
            newlySynced++;
            pendingSyncedBatch.push(t.id);
            // Batch React state updates every 5 tracks so IndexedDB sync never stutters Bluetooth playback!
            if (pendingSyncedBatch.length >= 5) {
              const batch = pendingSyncedBatch;
              pendingSyncedBatch = [];
              setSyncedIds((prev) => new Set([...prev, ...batch]));
            }
            // Cache cover ObjectURL too
            const covRec = await getCoverBlobRecord(t.id);
            if (covRec?.blob) {
              setCoverUrls((prev) => (prev[t.id] ? prev : { ...prev, [t.id]: URL.createObjectURL(covRec.blob) }));
            }
            // Yield gently to keep audio decoding & Bluetooth A2DP jitter-free
            await new Promise((r) => setTimeout(r, isPlayingRef.current ? 420 : 60));
          } catch {
            // Stop batch if PC disconnected mid-sync
            break;
          }
        }
        if (pendingSyncedBatch.length > 0) {
          const batch = pendingSyncedBatch;
          setSyncedIds((prev) => new Set([...prev, ...batch]));
        }
        if (newlySynced > 0) {
          showToast(
            'PRONTO PARA OUVIR OFFLINE',
            newlySynced === 1 ? '1 nova música salva no aparelho' : `${newlySynced} músicas salvas no aparelho`
          );
        }
      } finally {
        silentSyncingRef.current = false;
      }
    },
    [showToast]
  );

  // Bluetooth-Safe Web Audio Architecture:
  // 1) Default ("tap" mode): keeps <audio> 100% on native hardware-buffered Bluetooth A2DP output!
  //    Uses read-only captureStream() -> AnalyserNode (NOT connected to destination) so the 22-column LED
  //    equalizer reacts live to the real frequencies with ZERO WebAudio buffer underruns or Bluetooth stuttering!
  // 2) Explicit EQ ("eq" mode): only attaches createMediaElementSource() if the user manually enables non-flat EQ,
  //    using { latencyHint: 'playback' } for a large Bluetooth-safe buffer.
  const ensureAudioGraph = useCallback(
    ({ forceEq = false, refreshTap = false } = {}) => {
      const audio = audioRef.current;
      if (!audio) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const hasCustomEq = forceEq || eqGains.some((g) => Math.abs(Number(g) || 0) > 0.05);

      // If already in full EQ mode, nothing to upgrade
      if (analyserModeRef.current === 'eq' && audioCtxRef.current) return;

      // Upgrade from read-only tap to full EQ ONLY if user explicitly enabled non-flat EQ
      if (hasCustomEq) {
        try {
          if (audioCtxRef.current && analyserModeRef.current === 'tap') {
            audioCtxRef.current.close().catch(() => {});
            audioCtxRef.current = null;
            analyserRef.current = null;
          }
          const ctx = new AudioCtx({ latencyHint: 'playback' });
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.84;

          const filters = EQ_FREQUENCIES.map((freq, idx) => {
            const filter = ctx.createBiquadFilter();
            filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1.1;
            filter.gain.value = eqGains[idx] || 0;
            return filter;
          });

          let node = source;
          for (const f of filters) {
            node.connect(f);
            node = f;
          }
          node.connect(analyser);
          analyser.connect(ctx.destination);

          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
          eqFiltersRef.current = filters;
          analyserModeRef.current = 'eq';
        } catch {
          // ignore WebAudio fallback
        }
        return;
      }

      // Native Bluetooth-safe read-only tap for live LED equalizer (NEVER routes speaker output through WebAudio!)
      // Always refresh the captureStream tap when audio.src changes (Chromium silences the previous stream track on src swap!)
      const hasLiveTap =
        !refreshTap &&
        analyserModeRef.current === 'tap' &&
        audioCtxRef.current &&
        tapStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live');
      if (hasLiveTap) return;

      if (analyserModeRef.current === 'tap' && audioCtxRef.current) {
        tapStreamRef.current?.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
        tapStreamRef.current = null;
        analyserModeRef.current = 'none';
      }

      const captureFn = audio.captureStream || audio.mozCaptureStream;
      if (typeof captureFn === 'function') {
        try {
          const stream = captureFn.call(audio);
          if (stream && stream.getAudioTracks().length > 0) {
            const ctx = new AudioCtx({ latencyHint: 'playback' });
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.84;
            // Intentionally NOT connected to ctx.destination -> native Bluetooth A2DP handles 100% of audio output!
            source.connect(analyser);

            audioCtxRef.current = ctx;
            analyserRef.current = analyser;
            tapStreamRef.current = stream;
            analyserModeRef.current = 'tap';
          }
        } catch {
          // Safe fallback: native <audio> continues playing cleanly without stuttering
        }
      }
    },
    [eqGains]
  );

  // Suspend read-only analyser AudioContext when screen turns off / app goes to background (0% WebAudio CPU in pocket!)
  useEffect(() => {
    const onVisChange = () => {
      const ctx = audioCtxRef.current;
      if (!ctx || analyserModeRef.current !== 'tap') return;
      if (document.hidden) {
        if (ctx.state === 'running') ctx.suspend().catch(() => {});
      } else if (isPlayingRef.current) {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const updateEqBand = useCallback(
    (bandIndex, gainDb) => {
      setEqPreset('custom');
      setEqGains((prev) => {
        const next = [...prev];
        next[bandIndex] = gainDb;
        if (next.some((g) => Math.abs(g) > 0.05) && analyserModeRef.current !== 'eq') {
          ensureAudioGraph({ forceEq: true });
        }
        if (eqFiltersRef.current[bandIndex]) {
          eqFiltersRef.current[bandIndex].gain.value = gainDb;
        }
        setMeta('eqGains', next);
        setMeta('eqPreset', 'custom');
        return next;
      });
    },
    [ensureAudioGraph]
  );

  const applyEqPreset = useCallback(
    (presetKey) => {
      const values = EQ_PRESETS[presetKey] || EQ_PRESETS.flat;
      setEqPreset(presetKey);
      setEqGains(values);
      if (values.some((g) => Math.abs(g) > 0.05) && analyserModeRef.current !== 'eq') {
        ensureAudioGraph({ forceEq: true });
      }
      values.forEach((g, idx) => {
        if (eqFiltersRef.current[idx]) {
          eqFiltersRef.current[idx].gain.value = g;
        }
      });
      setMeta('eqGains', values);
      setMeta('eqPreset', presetKey);
      playP3Tick();
    },
    [ensureAudioGraph]
  );

  const refreshFromServer = useCallback(async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const [healthRes, libRes] = await Promise.all([
        fetch('/api/health', { signal: controller.signal }),
        fetch('/api/library', { signal: controller.signal }),
      ]);
      clearTimeout(timer);

      if (!healthRes.ok || !libRes.ok) throw new Error('offline');
      const health = await healthRes.json();
      const lib = await libRes.json();

      setServerInfo(health);
      setIsOnlinePc(true);

      // Merge any offline likes/playlists/playCounts back to PC seamlessly
      const localTracks = await loadTracksFromVault();
      const localPlaylists = await loadPlaylistsFromVault();
      if (localTracks.length > 0) {
        const trackStats = {};
        for (const lt of localTracks) {
          trackStats[lt.id] = {
            liked: lt.liked,
            playCount: lt.playCount || 0,
            skipCount: lt.skipCount || 0,
            completionSum: lt.completionSum || 0,
            lastPlayedAt: lt.lastPlayedAt || 0,
          };
        }
        try {
          const syncRes = await fetch('/api/sync/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trackStats, playlists: localPlaylists }),
          });
          if (syncRes.ok) {
            const merged = await syncRes.json();
            if (Array.isArray(merged.tracks)) lib.tracks = merged.tracks;
            if (Array.isArray(merged.playlists)) lib.playlists = merged.playlists;
          }
        } catch {
          // ignore
        }
      }

      const freshTracks = lib.tracks || [];
      const freshPlaylists = lib.playlists || [];
      const serverSig = `${lib.updatedAt || 0}:${freshTracks.length}:${freshPlaylists.length}`;
      const hasChanges = serverSig !== lastServerSigRef.current || tracksRef.current.length !== freshTracks.length;

      if (hasChanges) {
        lastServerSigRef.current = serverSig;
        setTracks(freshTracks);
        setPlaylists(freshPlaylists);
        await saveTracksToVault(freshTracks);
        await savePlaylistsToVault(freshPlaylists);
        await refreshSyncedIds();
      }

      // Silently cache new/updated songs offline in background!
      runSilentAutoSync(freshTracks);

      return { online: true, tracks: freshTracks };
    } catch {
      setIsOnlinePc(false);
      return { online: false, tracks: tracksRef.current };
    }
  }, [refreshSyncedIds, runSilentAutoSync]);

  // Initial boot: hydrate IndexedDB instantly (0ms offline boot!), then sync with PC
  useEffect(() => {
    let mounted = true;
    (async () => {
      requestPersistentStorage();
      const [vaultTracks, vaultPlaylists, savedSfx, savedEq, savedEqPreset, savedLastTrack, savedLastTime] = await Promise.all([
        loadTracksFromVault(),
        loadPlaylistsFromVault(),
        getMeta('sfxEnabled', true),
        getMeta('eqGains', EQ_PRESETS.flat),
        getMeta('eqPreset', 'flat'),
        getMeta('lastTrackId', null),
        getMeta('lastTrackTime', 0),
      ]);

      if (!mounted) return;
      if (vaultTracks.length > 0) setTracks(vaultTracks);
      if (vaultPlaylists.length > 0) setPlaylists(vaultPlaylists);
      setSfxEnabledState(Boolean(savedSfx));
      setUiSfxEnabled(Boolean(savedSfx));
      // Migrate legacy default 'persona' preset cleanly to native Bluetooth-safe 'flat' unless user explicitly picked another EQ
      if (savedEqPreset && savedEqPreset !== 'persona') {
        if (Array.isArray(savedEq)) setEqGains(savedEq);
        setEqPreset(savedEqPreset);
      } else {
        setEqGains(EQ_PRESETS.flat);
        setEqPreset('flat');
      }
      if (savedLastTrack) {
        setCurrentTrackId(savedLastTrack);
        const restoredSec = Number(savedLastTime) || 0;
        if (restoredSec > 0) {
          currentTimeRef.current = restoredSec;
          setCurrentTime(restoredSec);
        }
      } else if (vaultTracks.length > 0) {
        setCurrentTrackId(vaultTracks[0].id);
      }

      await refreshSyncedIds();

      // Hydrate offline cover blobs
      const coverMap = {};
      for (const t of vaultTracks.slice(0, 80)) {
        const rec = await getCoverBlobRecord(t.id);
        if (rec?.blob) coverMap[t.id] = URL.createObjectURL(rec.blob);
      }
      if (mounted && Object.keys(coverMap).length > 0) {
        setCoverUrls((prev) => ({ ...prev, ...coverMap }));
      }

      const res = await refreshFromServer();
      if (mounted && res.online && res.tracks.length > 0 && !savedLastTrack) {
        setCurrentTrackId(res.tracks[0].id);
        setQueueIds(res.tracks.map((t) => t.id));
      }
    })();

    // Gentle 60s heartbeat (skipped while screen is off!) so IndexedDB/GC NEVER interrupts Bluetooth audio!
    const hb = setInterval(() => {
      if (!document.hidden) refreshFromServer();
    }, 60000);

    return () => {
      mounted = false;
      clearInterval(hb);
    };
  }, [refreshFromServer, refreshSyncedIds]);

  // Poll active downloads globally so any screen sees live download completion + Cut-In!
  useEffect(() => {
    if (!isOnlinePc) return;
    const hasActive = downloadJobs.some((j) => !['done', 'error'].includes(j.status));
    if (!hasActive) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/downloads');
        if (!res.ok) return;
        const data = await res.json();
        const list = data.jobs || [];
        setDownloadJobs(list);

        for (const j of list) {
          if (j.status === 'done' && !completedJobIdsRef.current.has(j.id)) {
            completedJobIdsRef.current.add(j.id);
            await refreshFromServer();
            showToast('MÚSICA ADICIONADA', j.title, { cutIn: true });
          }
        }
      } catch {
        // ignore
      }
    }, 1200);

    return () => clearInterval(timer);
  }, [downloadJobs, isOnlinePc, refreshFromServer, showToast]);

  // Start a music download from the unified search bar
  const startMusicDownload = useCallback(
    async (item) => {
      if (!isOnlinePc) {
        showToast('SEM CONEXÃO COM O PC', 'Conecte-se ao PC para baixar novas músicas.');
        return null;
      }
      playP3Confirm();
      try {
        const res = await fetch('/api/discover/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
        });
        const data = await res.json();
        if (data.ok && data.job) {
          setDownloadJobs((prev) => [data.job, ...prev.slice(0, 19)]);
          showToast('BAIXANDO...', item.title || 'Nova música');
          return data.job;
        }
      } catch {
        showToast('NÃO FOI POSSÍVEL BAIXAR', 'Tente novamente em instantes.');
      }
      return null;
    },
    [isOnlinePc, showToast]
  );

  // Load current track cover eagerly
  useEffect(() => {
    if (currentTrack?.hasCover) loadCoverForTrack(currentTrack);
  }, [currentTrack, loadCoverForTrack]);

  const recordTelemetry = useCallback(
    async (trackId, event, completion = 1) => {
      setTracks((prev) =>
        prev.map((t) => {
          if (t.id !== trackId) return t;
          const updated = {
            ...t,
            playCount: event === 'complete' ? (t.playCount || 0) + 1 : t.playCount || 0,
            skipCount: event === 'skip' ? (t.skipCount || 0) + 1 : t.skipCount || 0,
            completionSum: (t.completionSum || 0) + Math.max(0, Math.min(1, completion)),
            lastPlayedAt: Date.now(),
          };
          updateTrackInVault(updated).catch(() => {});
          return updated;
        })
      );
      if (isOnlinePc) {
        fetch(`/api/tracks/${encodeURIComponent(trackId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playEvent: event, completion }),
        }).catch(() => {});
      }
    },
    [isOnlinePc]
  );

  const playTrack = useCallback(
    async (track, customQueueTracks = null, sourceKey = null, { startAt = 0 } = {}) => {
      if (!track) return;
      const audio = audioRef.current;
      if (!audio) return;

      wasPlayingBeforePreviewRef.current = false;

      const isSameTrack = track.id === currentTrackId && Boolean(audio.src) && !audio.error;
      const isChangingPlaylist = Boolean(sourceKey && sourceKey !== activeSourceKey);

      // Same track in the SAME playlist/source -> keep current position without restarting!
      if (isSameTrack && !isChangingPlaylist && startAt === 0) {
        return;
      }

      // Same track in a DIFFERENT playlist -> reset to 0:00, switch activeSourceKey & replace queue completely!
      if (isSameTrack && isChangingPlaylist && startAt === 0) {
        setActiveSourceKey(sourceKey);
        setManualNextIds([]);
        if (Array.isArray(customQueueTracks) && customQueueTracks.length > 0) {
          const ids = customQueueTracks.map((t) => t.id);
          setQueueIds(shuffleMode === 'normal' ? fisherYatesShuffle(customQueueTracks, track.id).map((t) => t.id) : ids);
        }
        audio.pause();
        audio.currentTime = 0;
        audio.load();
        currentTimeRef.current = 0;
        setCurrentTime(0);
        setMeta('lastTrackTime', 0);
        try {
          await audio.play();
          setIsPlaying(true);
          ensureAudioGraph({ refreshTap: true });
          if (audioCtxRef.current?.state === 'suspended' && !document.hidden) {
            audioCtxRef.current.resume().catch(() => {});
          }
        } catch {
          setIsPlaying(false);
        }
        return;
      }

      if (sourceKey) {
        setActiveSourceKey(sourceKey);
        if (sourceKey !== activeSourceKey) {
          setManualNextIds([]);
        }
      }

      const cachedRec = await getAudioBlobRecord(track.id);
      let srcUrl = null;
      let isObjectUrl = false;

      if (cachedRec?.blob) {
        srcUrl = URL.createObjectURL(cachedRec.blob);
        isObjectUrl = true;
      } else if (isOnlinePc) {
        srcUrl = `/api/tracks/${encodeURIComponent(track.id)}/stream?quality=original`;
      } else {
        showToast('AGUARDANDO SINCRONIA', 'Esta faixa ainda não chegou ao celular.');
        return;
      }

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      if (isObjectUrl) activeObjectUrlRef.current = srcUrl;

      if (Array.isArray(customQueueTracks) && customQueueTracks.length > 0) {
        const ids = customQueueTracks.map((t) => t.id);
        setQueueIds(shuffleMode === 'normal' ? fisherYatesShuffle(customQueueTracks, track.id).map((t) => t.id) : ids);
      } else if (queueIds.length === 0) {
        setQueueIds(tracksRef.current.map((t) => t.id));
      }

      setCurrentTrackId(track.id);
      setMeta('lastTrackId', track.id);
      currentTimeRef.current = startAt;
      setCurrentTime(startAt);
      setMeta('lastTrackTime', startAt);
      recentPlayedRef.current = [...recentPlayedRef.current.slice(-40), track.id];

      audio.crossOrigin = 'anonymous';
      audio.src = srcUrl;
      audio.load();

      if (startAt > 0) {
        const seekOnce = () => {
          try {
            if (isFinite(audio.duration) && startAt < audio.duration - 1) {
              audio.currentTime = startAt;
            }
          } catch {
            // ignore
          }
          audio.removeEventListener('loadedmetadata', seekOnce);
        };
        audio.addEventListener('loadedmetadata', seekOnce);
      }

      try {
        await audio.play();
        setIsPlaying(true);
        // Fresh read-only captureStream tap on every new audio.src so LEDs always dance on track switches!
        ensureAudioGraph({ refreshTap: true });
        if (audioCtxRef.current?.state === 'suspended' && !document.hidden) {
          audioCtxRef.current.resume().catch(() => {});
        }
        recordTelemetry(track.id, 'start', 0);
      } catch {
        setIsPlaying(false);
      }

      updateMediaSessionMetadata(track);
      syncMediaSessionPosition(audio);
    },
    [
      activeSourceKey,
      currentTrackId,
      ensureAudioGraph,
      isOnlinePc,
      queueIds.length,
      recordTelemetry,
      showToast,
      shuffleMode,
      syncMediaSessionPosition,
      updateMediaSessionMetadata,
    ]
  );

  playTrackRef.current = playTrack;

  // Self-healing resume for Bluetooth headset Play button & Toggle Play/Pause:
  // If Android unloaded the decoder or Blob URL while paused in background, automatically re-hydrates from IndexedDB at the exact saved second!
  const resumeFromMediaSession = useCallback(async () => {
    const audio = audioRef.current;
    const track = currentTrackRef.current || tracksRef.current[0];
    if (!audio || !track) return;

    const savedPos = currentTimeRef.current || 0;

    if (audio.src && !audio.error && audio.readyState >= 1) {
      try {
        if (audioCtxRef.current?.state === 'suspended' && !document.hidden) {
          audioCtxRef.current.resume().catch(() => {});
        }
        await audio.play();
        setIsPlaying(true);
        syncMediaSessionPosition(audio);
        return;
      } catch {
        // Fall through to full re-hydration below
      }
    }

    await playTrackRef.current?.(track, null, null, { startAt: savedPos });
  }, [syncMediaSessionPosition]);

  resumeFromMediaSessionRef.current = resumeFromMediaSession;

  // Auto-pause main music during 30s search preview & resume seamlessly when preview stops!
  const pauseForPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      wasPlayingBeforePreviewRef.current = true;
      audio.pause();
      setIsPlaying(false);
    }
  }, []);

  const resumeAfterPreview = useCallback(() => {
    if (!wasPlayingBeforePreviewRef.current) return;
    wasPlayingBeforePreviewRef.current = false;
    const audio = audioRef.current;
    if (audio && audio.src && audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  }, []);

  const togglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    wasPlayingBeforePreviewRef.current = false;
    if (!currentTrack) {
      const firstPlayable = tracks.find((t) => syncedIds.has(t.id)) || tracks[0];
      if (firstPlayable) playTrack(firstPlayable, tracks);
      return;
    }
    if (!audio.src) {
      playTrack(currentTrack, null, null, { startAt: currentTimeRef.current || 0 });
      return;
    }
    if (audio.paused) {
      await resumeFromMediaSession();
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, playTrack, resumeFromMediaSession, syncedIds, tracks]);

  const getPlayablePool = useCallback(() => {
    const baseList =
      queueIds.length > 0 ? queueIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean) : tracks;
    if (isOnlinePc) return baseList;
    const offlineOnly = baseList.filter((t) => syncedIds.has(t.id));
    return offlineOnly.length > 0 ? offlineOnly : tracks.filter((t) => syncedIds.has(t.id));
  }, [isOnlinePc, queueIds, syncedIds, tracks]);

  const nextTrack = useCallback(
    ({ fromAutoEnd = false } = {}) => {
      const audio = audioRef.current;
      if (currentTrack && !fromAutoEnd && audio && audio.duration > 10) {
        const ratio = audio.currentTime / audio.duration;
        recordTelemetry(currentTrack.id, ratio >= 0.72 ? 'complete' : 'skip', ratio);
      }
      if (fromAutoEnd && loopMode === 'one' && currentTrack) {
        if (audio) {
          audio.currentTime = 0;
          audio.play().catch(() => {});
        }
        return;
      }
      if (manualNextIds.length > 0) {
        const [nextId, ...rest] = manualNextIds;
        setManualNextIds(rest);
        const t = tracks.find((item) => item.id === nextId);
        if (t) {
          playTrack(t);
          return;
        }
      }
      const pool = getPlayablePool();
      if (pool.length === 0) return;

      if (shuffleMode === 'smart') {
        const picked = pickNextSmartTrack(pool, currentTrack, recentPlayedRef.current);
        if (picked) playTrack(picked);
        return;
      }

      const idx = pool.findIndex((t) => t.id === currentTrackId);
      const nextIdx = idx + 1;
      if (nextIdx < pool.length) playTrack(pool[nextIdx]);
      else if (loopMode === 'all' || !fromAutoEnd) playTrack(pool[0]);
      else setIsPlaying(false);
    },
    [currentTrack, currentTrackId, getPlayablePool, loopMode, manualNextIds, playTrack, recordTelemetry, shuffleMode, tracks]
  );
  nextTrackRef.current = nextTrack;

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3.5) {
      audio.currentTime = 0;
      return;
    }
    const pool = getPlayablePool();
    if (pool.length === 0) return;

    const hist = recentPlayedRef.current;
    if (hist.length >= 2) {
      const prevId = hist[hist.length - 2];
      const prevObj = pool.find((t) => t.id === prevId);
      if (prevObj) {
        recentPlayedRef.current = hist.slice(0, -1);
        playTrack(prevObj);
        return;
      }
    }
    const idx = pool.findIndex((t) => t.id === currentTrackId);
    playTrack(pool[idx <= 0 ? pool.length - 1 : idx - 1]);
  }, [currentTrackId, getPlayablePool, playTrack]);
  prevTrackRef.current = prevTrack;

  const seekTo = useCallback((seconds) => {
    const audio = audioRef.current;
    if (!audio || !isFinite(seconds)) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, seconds));
    setCurrentTime(audio.currentTime);
  }, []);

  const setVolume = useCallback((v) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const cycleShuffleMode = useCallback(() => {
    setShuffleMode((prev) => {
      const next = prev === 'off' ? 'normal' : prev === 'normal' ? 'smart' : 'off';
      if (next === 'normal') {
        const pool = getPlayablePool();
        setQueueIds(fisherYatesShuffle(pool, currentTrackId).map((t) => t.id));
        showToast('ALEATÓRIO', 'Ordem embaralhada');
        playP3Tick();
      } else if (next === 'smart') {
        showToast('ALEATÓRIO INTELIGENTE', 'Escolhendo faixas pelo seu ritmo e gosto', { cutIn: true });
      } else {
        setQueueIds(tracks.map((t) => t.id));
        showToast('ORDEM NORMAL', 'Sequência da lista');
        playP3Tick();
      }
      return next;
    });
  }, [currentTrackId, getPlayablePool, showToast, tracks]);

  const startSmartShuffleOn = useCallback(
    (list, sourceKey = null) => {
      const pool = list?.length ? list : tracks;
      if (!pool.length) return;
      setShuffleMode('smart');
      if (sourceKey) setActiveSourceKey(sourceKey);
      setManualNextIds([]);
      setQueueIds(pool.map((t) => t.id));
      const picked = pickNextSmartTrack(pool, currentTrack, recentPlayedRef.current) || pool[0];
      showToast('ALEATÓRIO INTELIGENTE', 'Mix personalizado em andamento', { cutIn: true });
      playTrack(picked, pool, sourceKey);
    },
    [currentTrack, playTrack, showToast, tracks]
  );

  const cycleLoopMode = useCallback(() => {
    playP3Tick();
    setLoopMode((prev) => {
      const next = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      const labels = {
        off: ['REPETIÇÃO DESLIGADA', ''],
        all: ['REPETIR PLAYLIST', ''],
        one: ['REPETIR ESTA MÚSICA', ''],
      };
      showToast(labels[next][0], labels[next][1]);
      return next;
    });
  }, [showToast]);

  const addToQueueNext = useCallback(
    (track) => {
      setManualNextIds((prev) => [track.id, ...prev.filter((id) => id !== track.id)]);
      playP3Confirm();
      showToast('A SEGUIR', track.title);
    },
    [showToast]
  );

  const removeFromManualQueue = useCallback((trackId) => {
    setManualNextIds((prev) => prev.filter((id) => id !== trackId));
  }, []);

  const removeFromQueue = useCallback(
    (trackId) => {
      playP3Tick();
      setManualNextIds((prev) => prev.filter((id) => id !== trackId));
      setQueueIds((prev) => {
        const base = prev.length > 0 ? prev : tracksRef.current.map((t) => t.id);
        return base.filter((id) => id !== trackId);
      });
    },
    []
  );

  const moveUpcomingTrack = useCallback(
    (fromIndex, toIndex) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      // Materialize current visible upcoming list so ANY track can be reordered freely!
      const manual = manualNextIds.map((id) => tracksRef.current.find((t) => t.id === id)).filter(Boolean);
      const baseList =
        queueIds.length > 0
          ? queueIds.map((id) => tracksRef.current.find((t) => t.id === id)).filter(Boolean)
          : tracksRef.current;
      const pool = isOnlinePc ? baseList : baseList.filter((t) => syncedIds.has(t.id));
      let currentUpcoming = [];
      if (shuffleMode === 'smart') {
        const smart = buildSmartQueuePreview(pool, currentTrack, recentPlayedRef.current, 12);
        currentUpcoming = [...manual, ...smart.filter((s) => !manualNextIds.includes(s.id))];
      } else {
        const idx = pool.findIndex((t) => t.id === currentTrackId);
        const tail =
          idx >= 0 ? [...pool.slice(idx + 1), ...(loopMode === 'all' ? pool.slice(0, idx) : [])] : pool;
        currentUpcoming = [...manual, ...tail.filter((t) => !manualNextIds.includes(t.id))];
      }
      if (fromIndex >= currentUpcoming.length || toIndex >= currentUpcoming.length) return;

      const reordered = [...currentUpcoming];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);

      // Put current track at front followed by the exact reordered upcoming list
      const nextQueueIds = [
        ...(currentTrackId ? [currentTrackId] : []),
        ...reordered.map((t) => t.id).filter((id) => id !== currentTrackId),
      ];
      playP3Tick();
      if (shuffleMode === 'smart') setShuffleMode('off');
      setManualNextIds([]);
      setQueueIds(nextQueueIds);
    },
    [currentTrack, currentTrackId, isOnlinePc, loopMode, manualNextIds, queueIds, shuffleMode, syncedIds]
  );

  const clearUpcomingQueue = useCallback(() => {
    playP3Tick();
    setManualNextIds([]);
    setQueueIds(currentTrackId ? [currentTrackId] : []);
    showToast('FILA LIMPA', '');
  }, [currentTrackId, showToast]);

  const toggleLike = useCallback(
    async (trackId) => {
      playP3Confirm();
      let newLiked = false;
      setTracks((prev) =>
        prev.map((t) => {
          if (t.id !== trackId) return t;
          newLiked = !t.liked;
          const updated = { ...t, liked: newLiked };
          updateTrackInVault(updated).catch(() => {});
          return updated;
        })
      );
      if (isOnlinePc) {
        fetch(`/api/tracks/${encodeURIComponent(trackId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ liked: newLiked }),
        }).catch(() => {});
      }
    },
    [isOnlinePc]
  );

  const createNewPlaylist = useCallback(
    async ({ name, description = '', trackIds = [] }) => {
      playP3Confirm();
      if (isOnlinePc) {
        const res = await fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, description, trackIds }),
        });
        if (res.ok) {
          const data = await res.json();
          const next = [...playlists, data.playlist];
          setPlaylists(next);
          await savePlaylistsToVault(next);
          showToast('PLAYLIST CRIADA', data.playlist.name);
          return data.playlist;
        }
      }
      const offlinePl = {
        id: `pl-${Date.now().toString(36)}`,
        name: name.trim(),
        description: description.trim(),
        arcanaIndex: Math.floor(Math.random() * 22),
        trackIds,
        offlineCreated: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next = [...playlists, offlinePl];
      setPlaylists(next);
      await savePlaylistsToVault(next);
      showToast('PLAYLIST CRIADA', offlinePl.name);
      return offlinePl;
    },
    [isOnlinePc, playlists, showToast]
  );

  const updatePlaylistTracks = useCallback(
    async (playlistId, patch) => {
      const next = playlists.map((p) =>
        p.id === playlistId ? { ...p, ...patch, updatedAt: Date.now() } : p
      );
      setPlaylists(next);
      await savePlaylistsToVault(next);
      if (isOnlinePc) {
        fetch(`/api/playlists/${encodeURIComponent(playlistId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }).catch(() => {});
      }
    },
    [isOnlinePc, playlists]
  );

  const deleteExistingPlaylist = useCallback(
    async (playlistId) => {
      const next = playlists.filter((p) => p.id !== playlistId);
      setPlaylists(next);
      await savePlaylistsToVault(next);
      if (isOnlinePc) {
        fetch(`/api/playlists/${encodeURIComponent(playlistId)}`, { method: 'DELETE' }).catch(() => {});
      }
      showToast('PLAYLIST REMOVIDA', '');
    },
    [isOnlinePc, playlists, showToast]
  );

  const deleteTrackFromLibrary = useCallback(
    async (track) => {
      if (!isOnlinePc) return;
      const res = await fetch(`/api/tracks/${encodeURIComponent(track.id)}?deleteFile=true`, { method: 'DELETE' });
      if (res.ok) {
        await removeAudioFromVault(track.id);
        await refreshFromServer();
        showToast('MÚSICA REMOVIDA', track.title);
      }
    },
    [isOnlinePc, refreshFromServer, showToast]
  );

  const wipeCache = useCallback(async () => {
    await clearAllAudioBlobs();
    await refreshSyncedIds();
    showToast('MEMÓRIA LIBERADA', '');
  }, [refreshSyncedIds, showToast]);

  const setSfxEnabled = useCallback((val) => {
    setSfxEnabledState(val);
    setUiSfxEnabled(val);
    setMeta('sfxEnabled', val);
  }, []);

  // Register Bluetooth / Lock-Screen MediaSession handlers ONCE with stable refs so headset Play/Pause NEVER drops!
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const handlers = [
      ['play', () => resumeFromMediaSessionRef.current?.()],
      [
        'pause',
        () => {
          const a = audioRef.current;
          if (a) {
            currentTimeRef.current = a.currentTime || currentTimeRef.current;
            setMeta('lastTrackTime', currentTimeRef.current);
            a.pause();
          }
        },
      ],
      [
        'stop',
        () => {
          const a = audioRef.current;
          if (a) a.pause();
        },
      ],
      ['nexttrack', () => nextTrackRef.current?.()],
      ['previoustrack', () => prevTrackRef.current?.()],
      [
        'seekto',
        (details) => {
          const a = audioRef.current;
          if (a && details.seekTime != null) {
            a.currentTime = details.seekTime;
            currentTimeRef.current = details.seekTime;
            setCurrentTime(details.seekTime);
            syncMediaSessionPosition(a);
          }
        },
      ],
      [
        'seekbackward',
        (details) => {
          const a = audioRef.current;
          if (a) {
            const nextPos = Math.max(0, (a.currentTime || 0) - (details.seekOffset || 10));
            a.currentTime = nextPos;
            currentTimeRef.current = nextPos;
            setCurrentTime(nextPos);
            syncMediaSessionPosition(a);
          }
        },
      ],
      [
        'seekforward',
        (details) => {
          const a = audioRef.current;
          if (a && isFinite(a.duration)) {
            const nextPos = Math.min(a.duration, (a.currentTime || 0) + (details.seekOffset || 10));
            a.currentTime = nextPos;
            currentTimeRef.current = nextPos;
            setCurrentTime(nextPos);
            syncMediaSessionPosition(a);
          }
        },
      ],
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // ignore unsupported action on older browsers
      }
    }
  }, [syncMediaSessionPosition]);

  // Keep MediaSession metadata hydrated even on cold open/reload
  useEffect(() => {
    if (currentTrack) updateMediaSessionMetadata(currentTrack);
  }, [currentTrack, updateMediaSessionMetadata]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTimeUpdate = () => {
      const t = audio.currentTime || 0;
      currentTimeRef.current = t;
      setCurrentTime(t);
      const now = Date.now();
      if (now - lastSavedTimeAtRef.current > 5000) {
        lastSavedTimeAtRef.current = now;
        setMeta('lastTrackTime', t);
      }
    };
    const onLoadedMeta = () => {
      setDuration(isFinite(audio.duration) ? audio.duration : 0);
      syncMediaSessionPosition(audio);
    };
    const onSeeked = () => syncMediaSessionPosition(audio);
    const onEnded = () => {
      if (currentTrackId) recordTelemetry(currentTrackId, 'complete', 1);
      nextTrackRef.current?.({ fromAutoEnd: true });
    };
    const onPause = () => {
      setIsPlaying(false);
      currentTimeRef.current = audio.currentTime || currentTimeRef.current;
      setMeta('lastTrackTime', currentTimeRef.current);
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'paused';
        } catch {
          // ignore
        }
      }
      syncMediaSessionPosition(audio);
    };
    const onPlay = () => {
      setIsPlaying(true);
      ensureAudioGraph();
      if (audioCtxRef.current?.state === 'suspended' && !document.hidden) {
        audioCtxRef.current.resume().catch(() => {});
      }
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'playing';
        } catch {
          // ignore
        }
      }
      syncMediaSessionPosition(audio);
    };
    const onPageHide = () => {
      if (audio.currentTime > 0) setMeta('lastTrackTime', audio.currentTime);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMeta);
    audio.addEventListener('seeked', onSeeked);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMeta);
      audio.removeEventListener('seeked', onSeeked);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [currentTrackId, ensureAudioGraph, recordTelemetry, syncMediaSessionPosition]);

  const upcomingTracks = React.useMemo(() => {
    const manual = manualNextIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
    const pool = getPlayablePool();
    if (shuffleMode === 'smart') {
      const smart = buildSmartQueuePreview(pool, currentTrack, recentPlayedRef.current, 10);
      return [...manual, ...smart.filter((s) => !manualNextIds.includes(s.id))];
    }
    const idx = pool.findIndex((t) => t.id === currentTrackId);
    const tail = idx >= 0 ? [...pool.slice(idx + 1), ...(loopMode === 'all' ? pool.slice(0, idx) : [])] : pool;
    return [...manual, ...tail.filter((t) => !manualNextIds.includes(t.id))].slice(0, 20);
  }, [currentTrack, currentTrackId, getPlayablePool, loopMode, manualNextIds, shuffleMode, tracks]);

  const timeValue = React.useMemo(() => ({ currentTime, duration }), [currentTime, duration]);

  const value = React.useMemo(
    () => ({
      tracks,
      playlists,
      serverInfo,
      isOnlinePc,
      syncedIds,
      sfxEnabled,
      setSfxEnabled,
      downloadJobs,
      startMusicDownload,
      currentTrack,
      currentTrackId,
      activeSourceKey,
      isPlaying,
      volume,
      setVolume,
      shuffleMode,
      cycleShuffleMode,
      startSmartShuffleOn,
      loopMode,
      cycleLoopMode,
      eqGains,
      eqPreset,
      EQ_FREQUENCIES,
      updateEqBand,
      applyEqPreset,
      analyserRef,
      coverUrls,
      loadCoverForTrack,
      toast,
      showToast,
      upcomingTracks,
      manualNextIds,
      playTrack,
      pauseForPreview,
      resumeAfterPreview,
      togglePlayPause,
      nextTrack,
      prevTrack,
      seekTo,
      addToQueueNext,
      removeFromManualQueue,
      removeFromQueue,
      moveUpcomingTrack,
      clearUpcomingQueue,
      toggleLike,
      createNewPlaylist,
      updatePlaylistTracks,
      deleteExistingPlaylist,
      deleteTrackFromLibrary,
      wipeCache,
      refreshFromServer,
    }),
    [
      tracks,
      playlists,
      serverInfo,
      isOnlinePc,
      syncedIds,
      sfxEnabled,
      setSfxEnabled,
      downloadJobs,
      startMusicDownload,
      currentTrack,
      currentTrackId,
      activeSourceKey,
      isPlaying,
      volume,
      setVolume,
      shuffleMode,
      cycleShuffleMode,
      startSmartShuffleOn,
      loopMode,
      cycleLoopMode,
      eqGains,
      eqPreset,
      updateEqBand,
      applyEqPreset,
      coverUrls,
      loadCoverForTrack,
      toast,
      showToast,
      upcomingTracks,
      manualNextIds,
      playTrack,
      pauseForPreview,
      resumeAfterPreview,
      togglePlayPause,
      nextTrack,
      prevTrack,
      seekTo,
      addToQueueNext,
      removeFromManualQueue,
      removeFromQueue,
      moveUpcomingTrack,
      clearUpcomingQueue,
      toggleLike,
      createNewPlaylist,
      updatePlaylistTracks,
      deleteExistingPlaylist,
      deleteTrackFromLibrary,
      wipeCache,
      refreshFromServer,
    ]
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlaybackTimeContext.Provider value={timeValue}>
        <audio ref={audioRef} preload="auto" playsInline />
        {children}
      </PlaybackTimeContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function usePlaybackTime() {
  return useContext(PlaybackTimeContext);
}
