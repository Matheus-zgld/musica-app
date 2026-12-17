import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Download,
  Play,
  Square,
  Check,
  X,
  Loader2,
  Music,
  Disc3,
  ListPlus,
  WifiOff,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { searchLibraryTracks } from '../lib/fuzzySearch.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

function fmtDur(s) {
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function UnifiedSearchView({ initialQuery = '', onOpenPlayer }) {
  const {
    tracks,
    currentTrackId,
    isOnlinePc,
    coverUrls,
    downloadJobs,
    startMusicDownload,
    playTrack,
    pauseForPreview,
    resumeAfterPreview,
    addToQueueNext,
  } = usePlayer();

  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState(() => (isOnlinePc ? 'download' : 'collection'));
  const [onlineResults, setOnlineResults] = useState([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [previewKey, setPreviewKey] = useState(null);

  const inputRef = useRef(null);
  const previewAudioRef = useRef(null);
  const abortRef = useRef(null);

  // Auto-switch to collection if user goes offline while on empty download tab
  useEffect(() => {
    if (!isOnlinePc && mode === 'download' && !query.trim()) {
      setMode('collection');
    }
  }, [isOnlinePc]);

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
      }
      resumeAfterPreview();
      abortRef.current?.abort();
    };
  }, [resumeAfterPreview]);

  // 1. Instant offline fuzzy matches in your downloaded library
  const localMatches = useMemo(() => {
    if (!query.trim()) return tracks.slice(0, 24);
    return searchLibraryTracks(tracks, query.trim());
  }, [tracks, query]);

  // 2. Live search across music APIs (Deezer + iTunes + YouTube) only when in "Baixar" mode!
  const runOnlineSearch = async (term) => {
    const clean = term.trim();
    if (!clean || !isOnlinePc) {
      setOnlineResults([]);
      setSearchingOnline(false);
      return;
    }

    // If user pasted a direct link, don't search — offer direct download card
    if (/^https?:\/\//i.test(clean)) {
      setOnlineResults([]);
      setSearchingOnline(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSearchingOnline(true);
    try {
      const res = await fetch(`/api/discover/search?q=${encodeURIComponent(clean)}&source=all`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('fail');
      const data = await res.json();
      setOnlineResults(data.results || []);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setOnlineResults([]);
      }
    } finally {
      if (!controller.signal.aborted) setSearchingOnline(false);
    }
  };

  const isDirectUrl = /^https?:\/\//i.test(query.trim());

  // Auto-switch to Baixar if user pastes a direct URL
  useEffect(() => {
    if (isDirectUrl && mode !== 'download') {
      setMode('download');
    }
  }, [isDirectUrl, mode]);

  // Debounced live API search while typing in "Baixar" mode
  useEffect(() => {
    if (mode !== 'download') {
      abortRef.current?.abort();
      setSearchingOnline(false);
      return;
    }
    const clean = query.trim();
    if (!clean) {
      setOnlineResults([]);
      setSearchingOnline(false);
      return;
    }
    const timer = setTimeout(() => {
      runOnlineSearch(clean);
    }, 340);
    return () => clearTimeout(timer);
  }, [query, mode, isOnlinePc]);

  const togglePreview = (item, key) => {
    if (!item.previewUrl) return;
    if (previewKey === key) {
      previewAudioRef.current?.pause();
      setPreviewKey(null);
      resumeAfterPreview();
      return;
    }
    // Pause main music automatically while listening to 30s preview!
    pauseForPreview();
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => {
        setPreviewKey(null);
        resumeAfterPreview();
      };
    }
    previewAudioRef.current.src = item.previewUrl;
    previewAudioRef.current.play().catch(() => {
      setPreviewKey(null);
      resumeAfterPreview();
    });
    setPreviewKey(key);
  };

  // Find active download job matching a search result
  const findJobForItem = (item) => {
    const tLow = (item.title || '').toLowerCase();
    return downloadJobs.find(
      (j) =>
        (j.title || '').toLowerCase() === tLow &&
        (!item.artist || (j.artist || '').toLowerCase().includes((item.artist || '').toLowerCase().slice(0, 6)))
    );
  };

  const activeDownloads = downloadJobs.filter((j) => !['done', 'error'].includes(j.status));

  return (
    <div className="dh-search-view">
      {/* LIVE UNIFIED SEARCH BAR + MINIMALIST 2-FILTER SWITCH */}
      <div className="dh-search-header">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isDirectUrl) {
              startMusicDownload({ url: query.trim(), title: 'Música via Link' });
              setQuery('');
            } else if (mode === 'download') {
              runOnlineSearch(query);
            }
          }}
        >
          <div className="dh-live-input-wrap">
            <Search size={18} color="var(--p3-cyan)" />
            <input
              ref={inputRef}
              className="dh-live-input"
              placeholder={mode === 'collection' ? 'Buscar na coleção...' : 'Buscar para baixar ou link...'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setOnlineResults([]);
                  inputRef.current?.focus();
                }}
                style={{ color: 'rgba(255,255,255,0.65)', padding: 4 }}
              >
                <X size={17} />
              </button>
            )}
          </div>
        </form>

        {/* ULTRA-MINIMALIST 2-FILTER SEGMENTED SWITCH: COLEÇÃO | BAIXAR */}
        <div className="dh-search-filter-bar" role="tablist" aria-label="Filtro de pesquisa">
          <div className={`dh-search-filter-thumb ${mode === 'download' ? 'right' : 'left'}`} aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'collection'}
            className={`dh-search-filter-btn ${mode === 'collection' ? 'active' : ''}`}
            onClick={() => {
              if (mode !== 'collection') {
                playP3Tick();
                setMode('collection');
                inputRef.current?.focus();
              }
            }}
          >
            <Disc3 size={15} strokeWidth={2.1} />
            <span>Coleção</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'download'}
            className={`dh-search-filter-btn ${mode === 'download' ? 'active' : ''}`}
            onClick={() => {
              if (mode !== 'download') {
                playP3Tick();
                setMode('download');
                inputRef.current?.focus();
              }
            }}
          >
            <Download size={15} strokeWidth={2.1} />
            <span>Baixar</span>
          </button>
        </div>
      </div>

      <div className="dh-scroll" style={{ paddingBottom: 40 }}>
        {/* DIRECT LINK ACTION */}
        {isDirectUrl && isOnlinePc && (
          <div className="dh-track-item" style={{ borderColor: 'var(--p3-cyan)' }}>
            <div className="dh-track-art">
              <Download size={20} color="var(--p3-cyan)" />
            </div>
            <div className="dh-track-meta">
              <div className="dh-track-name">Baixar música deste link</div>
              <div className="dh-track-sub">{query.trim()}</div>
            </div>
            <button
              className="dh-pill-btn"
              onClick={() => {
                startMusicDownload({ url: query.trim(), title: 'Nova Música' });
                setQuery('');
              }}
            >
              <Download size={14} />
              <span>Baixar</span>
            </button>
          </div>
        )}

        {/* LIVE DOWNLOADING STRIP (subtle, minimalist) */}
        {activeDownloads.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div className="dh-section-label">BAIXANDO AGORA</div>
            {activeDownloads.map((job) => (
              <div key={job.id} className="dh-track-item" style={{ borderColor: 'rgba(0, 229, 255, 0.45)' }}>
                <div className="dh-track-art">
                  <Loader2 size={20} color="var(--p3-cyan)" style={{ animation: 'spin 1s linear infinite' }} />
                </div>
                <div className="dh-track-meta">
                  <div className="dh-track-name">{job.title}</div>
                  <div className="dh-track-sub">{job.artist || 'Salvando na sua coleção...'}</div>
                  <div
                    style={{
                      height: 3,
                      borderRadius: 99,
                      background: 'rgba(255,255,255,0.12)',
                      marginTop: 6,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${job.progress}%`,
                        height: '100%',
                        background: 'var(--p3-cyan)',
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* MODE 1: MINHA COLEÇÃO (LOCAL / OFFLINE LIBRARY) */}
        {mode === 'collection' && (
          <div>
            {localMatches.length > 0 ? (
              localMatches.map((track) => {
                const cov = coverUrls[track.id] || (track.hasCover && isOnlinePc ? track.coverUrl : null);
                const isCurrent = track.id === currentTrackId;
                return (
                  <div key={track.id} className={`dh-track-item ${isCurrent ? 'active' : ''}`}>
                    <div
                      className="dh-track-art"
                      onClick={() => {
                        playP3Confirm();
                        playTrack(track, localMatches);
                        onOpenPlayer();
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      {cov ? <img src={cov} alt="" loading="lazy" /> : <Music size={19} color="var(--p3-cyan)" />}
                    </div>
                    <div
                      className="dh-track-meta"
                      onClick={() => {
                        playP3Confirm();
                        playTrack(track, localMatches);
                        onOpenPlayer();
                      }}
                    >
                      <div className="dh-track-name">{track.title}</div>
                      <div className="dh-track-sub">
                        {track.artist} {track.duration ? `· ${fmtDur(track.duration)}` : ''}
                      </div>
                    </div>
                    <button
                      className="dh-action-circle"
                      onClick={() => addToQueueNext(track)}
                      title="Tocar a seguir"
                    >
                      <ListPlus size={16} />
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="dh-search-empty">
                <div className="dh-search-empty-orb">
                  <Disc3 size={24} color="var(--p3-cyan)" />
                </div>
                <div className="dh-search-empty-title">
                  {query.trim() ? 'Nada na coleção' : 'Coleção vazia'}
                </div>
                {query.trim() && isOnlinePc && (
                  <button
                    type="button"
                    className="dh-pill-btn"
                    style={{ marginTop: 12 }}
                    onClick={() => {
                      playP3Tick();
                      setMode('download');
                    }}
                  >
                    <Download size={14} />
                    <span>Buscar para baixar</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* MODE 2: BAIXAR (ONLINE DISCOVERY & DOWNLOADS) */}
        {mode === 'download' && !isDirectUrl && (
          <div>
            {!isOnlinePc ? (
              <div className="dh-search-empty">
                <div className="dh-search-empty-orb">
                  <WifiOff size={22} color="rgba(195, 228, 255, 0.72)" />
                </div>
                <div className="dh-search-empty-title">Offline</div>
                <div className="dh-search-empty-sub">Conecte ao PC para baixar novas músicas</div>
              </div>
            ) : !query.trim() ? (
              <div className="dh-search-empty">
                <div className="dh-search-empty-orb">
                  <Download size={23} color="var(--p3-cyan)" />
                </div>
                <div className="dh-search-empty-title">Baixar músicas</div>
                <div className="dh-search-empty-sub">Música, artista ou link</div>
              </div>
            ) : searchingOnline ? (
              <div className="dh-search-empty">
                <Loader2 size={24} color="var(--p3-cyan)" style={{ animation: 'spin 1s linear infinite' }} />
              </div>
            ) : onlineResults.length === 0 ? (
              <div className="dh-search-empty">
                <div className="dh-search-empty-title">Nenhum resultado</div>
              </div>
            ) : (
              onlineResults.map((item) => {
                const key = `${item.provider}-${item.providerId}`;
                const job = findJobForItem(item);
                const isDownloading = job && !['done', 'error'].includes(job.status);
                const localMatch =
                  (item.localTrackId && tracks.find((t) => t.id === item.localTrackId)) ||
                  (job?.status === 'done' && job.trackId ? tracks.find((t) => t.id === job.trackId) : null);
                const isPreviewing = previewKey === key;

                return (
                  <div key={key} className="dh-track-item">
                    <div className="dh-track-art">
                      {item.coverUrl ? (
                        <img src={item.coverUrl} alt="" loading="lazy" />
                      ) : (
                        <Music size={19} color="var(--p3-cyan)" />
                      )}
                    </div>

                    <div
                      className="dh-track-meta"
                      onClick={() => {
                        if (localMatch) {
                          playP3Confirm();
                          playTrack(localMatch, tracks);
                          onOpenPlayer();
                        } else if (!isDownloading) {
                          startMusicDownload(item);
                        }
                      }}
                    >
                      <div className="dh-track-name">{item.title}</div>
                      <div className="dh-track-sub">
                        {item.artist} {item.duration ? `· ${fmtDur(item.duration)}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {item.previewUrl && !localMatch && (
                        <button
                          className="dh-action-circle"
                          onClick={() => {
                            playP3Tick();
                            togglePreview(item, key);
                          }}
                          title="Ouvir prévia"
                        >
                          {isPreviewing ? (
                            <Square size={13} fill="currentColor" />
                          ) : (
                            <Play size={14} fill="currentColor" style={{ marginLeft: 1 }} />
                          )}
                        </button>
                      )}

                      {localMatch ? (
                        <button
                          className="dh-action-circle"
                          style={{ background: 'rgba(0, 229, 255, 0.22)', borderColor: 'var(--p3-cyan)', color: 'var(--p3-cyan)' }}
                          onClick={() => {
                            playP3Confirm();
                            playTrack(localMatch, tracks);
                            onOpenPlayer();
                          }}
                          title="Já baixada — tocar agora"
                        >
                          <Check size={16} />
                        </button>
                      ) : isDownloading ? (
                        <div className="dh-action-circle" style={{ borderColor: 'var(--p3-cyan)' }}>
                          <Loader2 size={16} color="var(--p3-cyan)" style={{ animation: 'spin 1s linear infinite' }} />
                        </div>
                      ) : (
                        <button
                          className="dh-action-circle dl"
                          onClick={() => startMusicDownload(item)}
                          title="Baixar para sua coleção"
                        >
                          <Download size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
