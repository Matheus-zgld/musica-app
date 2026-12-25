import React, { useState, useEffect, useRef, memo } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Sparkles,
  Repeat,
  Repeat1,
  Heart,
  ListMusic,
  FileText,
  PlusCircle,
  Disc3,
  Radio,
  SlidersHorizontal,
  X,
  Volume2,
  Search,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Music,
} from 'lucide-react';
import { usePlayer, usePlaybackTime } from '../context/PlayerContext.jsx';
import { getArcana } from '../lib/arcana.js';
import { findSimilarTracks } from '../lib/fuzzySearch.js';
import { extractCoverPalette, DEFAULT_P3_PALETTE } from '../lib/colorPalette.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

function formatTime(sec) {
  if (!sec || !isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// 22 musical frequency-mapped LED columns (animated live to Web Audio API at 60fps via GPU scaleY, zero React re-renders!)
const LED_COL_COUNT = 22;
const LED_BRICKS = 12;
const LED_REST_HEIGHTS = [
  0.25, 0.42, 0.33, 0.17, 0.33, 0.5, 0.33, 0.17, 0.42, 0.5, 0.25, 0.33, 0.42, 0.25, 0.17, 0.42, 0.5, 0.33, 0.25, 0.33, 0.42, 0.25,
];

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// Isolated Seek Bar component — ONLY this tiny component re-renders on audio timeupdate!
const PlayerSeekBar = memo(function PlayerSeekBar({ fallbackDuration, onSeek }) {
  const { currentTime, duration } = usePlaybackTime();
  const seekRef = useRef(null);
  const total = duration || fallbackDuration || 0;
  const pct = total > 0 ? Math.min(100, (currentTime / total) * 100) : 0;

  const handleSeek = (e) => {
    if (!seekRef.current || !total) return;
    const rect = seekRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(ratio * total);
  };

  return (
    <div className="dh-seek-area">
      <div ref={seekRef} className="dh-seek-hit" onClick={handleSeek} onTouchMove={handleSeek}>
        <div className="dh-seek-rail">
          <div className="dh-seek-fill dynamic" style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
      </div>
      <div className="dh-seek-times">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(total)}</span>
      </div>
    </div>
  );
});

// Isolated Synced Lyrics view — ONLY mounts & subscribes to currentTime when Lyrics sheet is open!
const SyncedLyricsContent = memo(function SyncedLyricsContent({ track, onSeek }) {
  const { currentTime } = usePlaybackTime();
  const activeIdx = React.useMemo(() => {
    if (!track?.syncedLyrics?.length) return -1;
    let idx = -1;
    for (let i = 0; i < track.syncedLyrics.length; i++) {
      if (currentTime >= track.syncedLyrics[i].time - 0.15) idx = i;
      else break;
    }
    return idx;
  }, [currentTime, track?.syncedLyrics]);

  if (track.syncedLyrics?.length > 0) {
    return (
      <div>
        {track.syncedLyrics.map((line, i) => (
          <div
            key={i}
            className={`dh-lyric-line ${i === activeIdx ? 'active' : ''}`}
            onClick={() => onSeek(line.time)}
          >
            {line.text}
          </div>
        ))}
      </div>
    );
  }
  if (track.lyrics) {
    return (
      <pre
        style={{
          whiteSpace: 'pre-wrap',
          fontFamily: 'var(--font-ui)',
          fontSize: 15,
          lineHeight: 1.7,
          color: 'rgba(235, 246, 255, 0.9)',
          margin: 0,
        }}
      >
        {track.lyrics}
      </pre>
    );
  }
  return (
    <div style={{ textAlign: 'center', padding: '28px 10px', opacity: 0.65, fontSize: 13.5 }}>
      Letra indisponível para esta música.
    </div>
  );
});

export default function TarotPlayerView({ onOpenSearch }) {
  const {
    tracks,
    playlists,
    currentTrack,
    isPlaying,
    volume,
    setVolume,
    shuffleMode,
    cycleShuffleMode,
    loopMode,
    cycleLoopMode,
    isOnlinePc,
    coverUrls,
    analyserRef,
    eqGains,
    eqPreset,
    EQ_FREQUENCIES,
    updateEqBand,
    applyEqPreset,
    upcomingTracks,
    playTrack,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    toggleLike,
    updatePlaylistTracks,
    createNewPlaylist,
    removeFromQueue,
    moveUpcomingTrack,
    clearUpcomingQueue,
    showToast,
  } = usePlayer();

  const [cardFlipped, setCardFlipped] = useState(false);
  const [activeSheet, setActiveSheet] = useState(null);
  const [newPlName, setNewPlName] = useState('');
  const [palette, setPalette] = useState(DEFAULT_P3_PALETTE);
  const [prevPalette, setPrevPalette] = useState(null);
  const [fadeStep, setFadeStep] = useState(0);
  const [dragQueueIdx, setDragQueueIdx] = useState(null);

  // Direct DOM refs for 120fps ZERO-React-rerender drag, tilt, parallax, beat aura & live LED equalizer!
  const cardWrapRef = useRef(null);
  const bgImgRef = useRef(null);
  const auraRef = useRef(null);
  const sheenRef = useRef(null);
  const ledColRefs = useRef([]);
  const ledLevelsRef = useRef(new Float32Array(LED_COL_COUNT));
  const dragRef = useRef({ active: false, startX: 0, startY: 0, dx: 0, dy: 0, moved: false, rafId: null });
  const paletteRef = useRef(palette);
  paletteRef.current = palette;

  const arcana = getArcana(currentTrack?.arcanaIndex ?? 6);
  const coverSrc = currentTrack
    ? coverUrls[currentTrack.id] || (currentTrack.hasCover && isOnlinePc ? currentTrack.coverUrl : null)
    : null;

  useEffect(() => {
    setCardFlipped(false);
  }, [currentTrack?.id]);

  // Extract dynamic color palette from album cover with smooth GPU opacity cross-fade
  useEffect(() => {
    let active = true;
    const applyNextPalette = (nextPal) => {
      if (!active || !nextPal) return;
      if (nextPal.accent === paletteRef.current.accent && nextPal.deep === paletteRef.current.deep) return;
      setPrevPalette(paletteRef.current);
      setPalette(nextPal);
      setFadeStep((k) => k + 1);
    };
    if (!coverSrc) {
      applyNextPalette(DEFAULT_P3_PALETTE);
      return;
    }
    extractCoverPalette(coverSrc).then(applyNextPalette);
    return () => {
      active = false;
    };
  }, [coverSrc]);

  // Apply drag transforms directly to GPU compositor layers (ZERO React setState!)
  const flushDragFrame = () => {
    const d = dragRef.current;
    d.rafId = null;
    const { dx, dy, active } = d;
    if (cardWrapRef.current) {
      const tiltY = dx * 0.34;
      const tiltX = -dy * 0.32;
      cardWrapRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(${active ? 1.04 : 1})`;
    }
    if (bgImgRef.current) {
      bgImgRef.current.style.transform = `scale(1.08) translate3d(${-dx * 0.12}px, ${-dy * 0.12}px, 0)`;
    }
    if (auraRef.current && active) {
      auraRef.current.style.transform = `translate3d(${dx * 0.6}px, ${dy * 0.6}px, 0) scale(1.06)`;
    }
    if (sheenRef.current) {
      const pal = paletteRef.current;
      const angle = 125 + dx * 0.8;
      const px = 50 + dx * 1.1;
      const py = 50 + dy * 1.1;
      sheenRef.current.style.background = `radial-gradient(circle at ${px}% ${py}%, rgba(255,255,255,0.28) 0%, rgba(${pal.accentRgb}, 0.18) 30%, transparent 62%), linear-gradient(${angle}deg, transparent 24%, rgba(255,255,255,0.12) 48%, transparent 68%)`;
    }
  };

  const handleCardPointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const d = dragRef.current;
    d.active = true;
    d.startX = e.clientX;
    d.startY = e.clientY;
    d.dx = 0;
    d.dy = 0;
    d.moved = false;
    if (cardWrapRef.current) {
      cardWrapRef.current.classList.add('dragging');
      cardWrapRef.current.style.transition = 'none';
    }
    if (bgImgRef.current) bgImgRef.current.style.transition = 'none';
  };

  const handleCardPointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active) return;
    const rawX = e.clientX - d.startX;
    const rawY = e.clientY - d.startY;
    if (Math.hypot(rawX, rawY) > 7) d.moved = true;
    d.dx = clamp(rawX * 0.48, -56, 56);
    d.dy = clamp(rawY * 0.44, -44, 44);
    if (!d.rafId) d.rafId = requestAnimationFrame(flushDragFrame);
  };

  const handleCardPointerEnd = () => {
    const d = dragRef.current;
    if (!d.active) return;
    const wasClick = !d.moved;
    d.active = false;
    d.dx = 0;
    d.dy = 0;
    if (d.rafId) {
      cancelAnimationFrame(d.rafId);
      d.rafId = null;
    }

    if (cardWrapRef.current) {
      cardWrapRef.current.classList.remove('dragging');
      cardWrapRef.current.style.transition = 'transform 0.58s cubic-bezier(0.22, 1.28, 0.36, 1)';
      cardWrapRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (bgImgRef.current) {
      bgImgRef.current.style.transition = 'transform 0.55s ease-out';
      bgImgRef.current.style.transform = 'scale(1.08) translate3d(0, 0, 0)';
    }
    if (auraRef.current) {
      auraRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
    }

    if (wasClick) {
      playP3Tick();
      setCardFlipped((f) => !f);
    }
  };

  // GPU-only live Web Audio LED Equalizer + Tarot beat aura — ZERO React re-renders!
  useEffect(() => {
    const setRestingLeds = () => {
      for (let i = 0; i < LED_COL_COUNT; i++) {
        const el = ledColRefs.current[i];
        if (el) el.style.transform = `scaleY(${LED_REST_HEIGHTS[i]})`;
        ledLevelsRef.current[i] = LED_REST_HEIGHTS[i];
      }
    };

    if (!isPlaying) {
      if (auraRef.current) {
        auraRef.current.style.opacity = '0.45';
        auraRef.current.style.transform = 'translate3d(0, 0, 0) scale(1)';
      }
      setRestingLeds();
      return;
    }

    let rafId = null;
    let data = null;
    const lastBricks = new Int8Array(LED_COL_COUNT);

    const tick = () => {
      // Never burn CPU animating LEDs when the phone screen is off / app is backgrounded!
      if (document.hidden) {
        rafId = null;
        return;
      }
      const analyser = analyserRef.current;
      if (analyser) {
        if (!data) data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);

        // 1. Beat aura pulse (bass bins 0..5)
        if (auraRef.current && !dragRef.current.active) {
          let bass = 0;
          for (let i = 0; i < 6; i++) bass += data[i];
          const energy = bass / (6 * 255);
          auraRef.current.style.opacity = String((0.55 + energy * 0.42).toFixed(2));
          auraRef.current.style.transform = `translate3d(0, 0, 0) scale(${(1 + energy * 0.14).toFixed(3)})`;
        }

        // 2. Live 22-band segmented LED bars quantized to whole bricks with fast attack & smooth gravity decay!
        const usableBins = Math.max(24, Math.floor(data.length * 0.72));
        const levels = ledLevelsRef.current;
        for (let i = 0; i < LED_COL_COUNT; i++) {
          const el = ledColRefs.current[i];
          if (!el) continue;
          const binIdx = Math.min(usableBins - 1, Math.floor((i / LED_COL_COUNT) * usableBins));
          const neighbor = Math.min(usableBins - 1, binIdx + 1);
          const raw = (data[binIdx] * 0.65 + data[neighbor] * 0.35) / 255;
          const boosted = Math.min(1, raw * (1.02 + (i / LED_COL_COUNT) * 0.45));

          const prev = levels[i] || 0.1;
          const smoothed = boosted > prev ? prev + (boosted - prev) * 0.58 : prev - (prev - boosted) * 0.18;
          levels[i] = smoothed;

          const bricksLit = Math.max(1, Math.min(LED_BRICKS, Math.round(smoothed * LED_BRICKS)));
          if (lastBricks[i] !== bricksLit) {
            lastBricks[i] = bricksLit;
            el.style.transform = `scaleY(${(bricksLit / LED_BRICKS).toFixed(4)})`;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    const onVisChange = () => {
      if (!document.hidden && !rafId) {
        rafId = requestAnimationFrame(tick);
      } else if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    document.addEventListener('visibilitychange', onVisChange);
    if (!document.hidden) rafId = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [analyserRef, isPlaying]);

  const similarTracks = React.useMemo(
    () => (currentTrack ? findSimilarTracks(currentTrack, tracks, 10) : []),
    [currentTrack, tracks]
  );

  const dynamicThemeVars = {
    '--pl-accent': palette.accent,
    '--pl-accent-rgb': palette.accentRgb,
    '--pl-secondary': palette.secondary,
    '--pl-secondary-rgb': palette.secondaryRgb,
    '--pl-deep': palette.deep,
    '--pl-deep-rgb': palette.deepRgb,
    '--pl-tint': palette.tint,
    '--pl-tint-rgb': palette.tintRgb,
  };

  return (
    <div className="dh-player-screen" style={dynamicThemeVars}>
      {/* FULL-SCREEN CLEAN FUNDO BEHIND EVERYTHING */}
      <div className="dh-player-bg-full">
        <img
          ref={bgImgRef}
          src="/assets/p3/fundo-clean.jpg"
          alt=""
          className="dh-player-bg-img"
          draggable={false}
        />
      </div>

      {/* SILKY GPU OPACITY CROSS-FADE PALETTE LAYERS */}
      {prevPalette && fadeStep > 0 && (
        <div
          key={`prev-${fadeStep}`}
          className="dh-player-palette-wash prev"
          style={{
            background: `radial-gradient(ellipse 92% 66% at 50% 24%, rgba(${prevPalette.accentRgb}, 0.82) 0%, rgba(${prevPalette.tintRgb}, 0.9) 55%, rgba(${prevPalette.deepRgb}, 0.96) 100%)`,
          }}
        />
      )}
      <div
        key={`curr-${fadeStep}`}
        className="dh-player-palette-wash curr"
        style={{
          background: `radial-gradient(ellipse 92% 66% at 50% 24%, rgba(${palette.accentRgb}, 0.82) 0%, rgba(${palette.tintRgb}, 0.9) 55%, rgba(${palette.deepRgb}, 0.96) 100%)`,
        }}
      />

      {/* DARK CONTRAST VEIL OVER BACKGROUND ONLY */}
      <div className="dh-player-dark-veil" />

      {/* BRIGHT FLOATING INTERACTIVE DRAGGABLE & FLIPPABLE 3D TAROT CARD */}
      <div className="dh-tarot-center-stage">
        <div ref={auraRef} className="dh-tarot-aura-bright" />

        <div
          ref={cardWrapRef}
          className="dh-tarot-drag-wrap"
          onPointerDown={handleCardPointerDown}
          onPointerMove={handleCardPointerMove}
          onPointerUp={handleCardPointerEnd}
          onPointerCancel={handleCardPointerEnd}
          title="Toque para virar ou arraste levemente"
        >
          <div className="dh-tarot-float-inner">
            <div className={`dh-tarot-3d ${cardFlipped ? 'flipped' : ''} ${isPlaying ? 'playing' : ''}`}>
              {/* FRONT FACE */}
              <div className="dh-tarot-face dh-tarot-front">
                <div className="dh-tarot-inner">
                  <div className="dh-tarot-art-wrap">
                    {coverSrc ? (
                      <img src={coverSrc} alt={currentTrack?.title || ''} className="dh-tarot-art" draggable={false} />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          color: 'var(--pl-accent)',
                          padding: 10,
                          textAlign: 'center',
                        }}
                      >
                        <Disc3 size={38} style={{ animation: isPlaying ? 'spin 6s linear infinite' : 'none' }} />
                        <span style={{ fontFamily: 'var(--font-display)', fontSize: 15, letterSpacing: '0.04em' }}>
                          musica.
                        </span>
                      </div>
                    )}
                    <div
                      ref={sheenRef}
                      className="dh-tarot-sheen"
                      style={{
                        background: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.22) 0%, rgba(${palette.accentRgb}, 0.14) 30%, transparent 62%), linear-gradient(125deg, transparent 24%, rgba(255,255,255,0.12) 48%, transparent 68%)`,
                      }}
                    />
                  </div>
                  <div className="dh-tarot-arch">
                    <div className="dh-tarot-numeral">{arcana.numeral}</div>
                    <div className="dh-tarot-arcana">{arcana.name}</div>
                  </div>
                </div>
              </div>

              {/* BACK FACE */}
              <div className="dh-tarot-face dh-tarot-back">
                <div className="dh-tarot-back-inner">
                  <div style={{ fontFamily: 'Georgia, serif', fontSize: 16, color: 'var(--pl-accent)' }}>
                    {arcana.numeral} · {arcana.jp}
                  </div>
                  {currentTrack ? (
                    <>
                      <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.3 }}>{currentTrack.title}</div>
                      <div style={{ fontSize: 12, color: 'rgba(235, 245, 255, 0.88)' }}>{currentTrack.artist}</div>
                      {currentTrack.album && currentTrack.album !== 'Single' && (
                        <div style={{ fontSize: 10.5, opacity: 0.72, marginTop: 4 }}>{currentTrack.album}</div>
                      )}
                      {currentTrack.year && (
                        <div style={{ fontSize: 11, color: 'var(--pl-accent)', marginTop: 2 }}>{currentTrack.year}</div>
                      )}
                    </>
                  ) : (
                    <div style={{ fontSize: 11.5, opacity: 0.72 }}>Nenhuma faixa ativa</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* FLOATING MINIMALIST PLAYER DECK */}
      <div className="dh-player-deck">
        {/* Live GPU-Animated Segmented LED Equalizer (22 columns dancing brick-by-brick to the music!) */}
        <div className="dh-led-eq" aria-hidden="true">
          {LED_REST_HEIGHTS.map((restScale, colIdx) => (
            <div key={colIdx} className="dh-led-col-slot">
              <div
                ref={(el) => {
                  ledColRefs.current[colIdx] = el;
                }}
                className="dh-led-col-mask"
                style={{ transform: `scaleY(${restScale})` }}
              />
            </div>
          ))}
        </div>

        {!currentTrack ? (
          <div style={{ textAlign: 'center', padding: '14px 4px' }}>
            <div className="dh-now-title" style={{ marginBottom: 10 }}>
              ESCOLHA UMA MÚSICA
            </div>
            <button className="dh-pill-btn" onClick={onOpenSearch}>
              <Search size={15} />
              <span>Pesquisar e Baixar</span>
            </button>
          </div>
        ) : (
          <>
            <div className="dh-now-header">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="dh-now-title">{currentTrack.title}</div>
                <div className="dh-now-artist">{currentTrack.artist}</div>
              </div>

              <button
                className={`dh-action-circle ${currentTrack.liked ? 'liked' : ''}`}
                onClick={() => toggleLike(currentTrack.id)}
                title="Favoritar"
              >
                <Heart size={18} fill={currentTrack.liked ? 'currentColor' : 'none'} />
              </button>
            </div>

            <PlayerSeekBar fallbackDuration={currentTrack.duration} onSeek={seekTo} />

            <div className="dh-transport">
              <button
                className={`dh-t-btn ${shuffleMode === 'smart' ? 'smart' : shuffleMode === 'normal' ? 'on-dynamic' : ''}`}
                onClick={cycleShuffleMode}
                title={
                  shuffleMode === 'off'
                    ? 'Aleatório'
                    : shuffleMode === 'normal'
                    ? 'Aleatório Inteligente'
                    : 'Desativar Aleatório'
                }
              >
                {shuffleMode === 'smart' ? <Sparkles size={21} /> : <Shuffle size={20} />}
                {shuffleMode !== 'off' && <span className="dh-t-dot" />}
              </button>

              <button className="dh-t-btn" onClick={prevTrack} title="Anterior">
                <SkipBack size={25} fill="currentColor" />
              </button>

              <button className="dh-play-orb dynamic" onClick={togglePlayPause} title={isPlaying ? 'Pausar' : 'Tocar'}>
                {isPlaying ? (
                  <Pause size={26} fill="currentColor" />
                ) : (
                  <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                )}
              </button>

              <button className="dh-t-btn" onClick={() => nextTrack()} title="Próxima">
                <SkipForward size={25} fill="currentColor" />
              </button>

              <button
                className={`dh-t-btn ${loopMode === 'one' ? 'smart' : loopMode === 'all' ? 'on-dynamic' : ''}`}
                onClick={cycleLoopMode}
                title="Repetir"
              >
                {loopMode === 'one' ? <Repeat1 size={21} /> : <Repeat size={20} />}
                {loopMode !== 'off' && <span className="dh-t-dot" />}
              </button>
            </div>

            <div className="dh-player-footer-icons">
              <button
                className={`dh-foot-icon ${activeSheet === 'lyrics' ? 'active-dynamic' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setActiveSheet('lyrics');
                }}
              >
                <FileText size={16} />
                <span>Letra</span>
              </button>

              <button
                className={`dh-foot-icon ${activeSheet === 'playlist' ? 'active-dynamic' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setActiveSheet('playlist');
                }}
              >
                <PlusCircle size={16} />
                <span>Playlist</span>
              </button>

              <button
                className={`dh-foot-icon ${activeSheet === 'queue' ? 'active-dynamic' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setActiveSheet('queue');
                }}
              >
                <ListMusic size={16} />
                <span>Fila</span>
              </button>

              <button
                className={`dh-foot-icon ${activeSheet === 'similar' ? 'active-dynamic' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setActiveSheet('similar');
                }}
              >
                <Radio size={16} />
                <span>Parecidas</span>
              </button>

              <button
                className={`dh-foot-icon ${activeSheet === 'eq' ? 'active-dynamic' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setActiveSheet('eq');
                }}
              >
                <SlidersHorizontal size={16} />
                <span>Som</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* CLEAN GLASS BOTTOM SHEETS */}
      {activeSheet && currentTrack && (
        <div className="dh-sheet-backdrop" onClick={() => setActiveSheet(null)}>
          <div
            className="dh-sheet"
            style={{ borderTopColor: `rgba(${palette.accentRgb}, 0.55)` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dh-sheet-head">
              <div className="dh-sheet-title">
                {activeSheet === 'lyrics' && 'LETRA'}
                {activeSheet === 'queue' && (shuffleMode === 'smart' ? 'A SEGUIR · INTELIGENTE' : 'FILA')}
                {activeSheet === 'similar' && 'MÚSICAS PARECIDAS'}
                {activeSheet === 'playlist' && 'SALVAR EM PLAYLIST'}
                {activeSheet === 'eq' && 'EQUALIZADOR'}
              </div>
              <button className="dh-circle-btn" style={{ width: 36, height: 36 }} onClick={() => setActiveSheet(null)}>
                <X size={17} />
              </button>
            </div>

            <div className="dh-sheet-scroll">
              {activeSheet === 'lyrics' && <SyncedLyricsContent track={currentTrack} onSeek={seekTo} />}

              {activeSheet === 'queue' && (
                <div>
                  <div className="dh-section-label" style={{ marginTop: 0, marginBottom: 8 }}>
                    TOCANDO AGORA
                  </div>
                  <div className="dh-track-item active" style={{ marginBottom: 16 }}>
                    <div className="dh-track-art">
                      {coverSrc ? <img src={coverSrc} alt="" /> : <Music size={18} color={palette.accent} />}
                    </div>
                    <div className="dh-track-meta">
                      <div className="dh-track-name">{currentTrack.title}</div>
                      <div className="dh-track-sub">{currentTrack.artist}</div>
                    </div>
                    {isPlaying && (
                      <span className="dh-wave-bars">
                        <i style={{ background: palette.accent }} />
                        <i style={{ background: palette.accent }} />
                        <i style={{ background: palette.accent }} />
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 10,
                    }}
                  >
                    <div className="dh-section-label" style={{ margin: 0 }}>
                      A SEGUIR ({upcomingTracks.length})
                    </div>
                    {upcomingTracks.length > 0 && (
                      <button
                        className="dh-pill-btn ghost"
                        style={{ padding: '5px 12px', fontSize: 11 }}
                        onClick={clearUpcomingQueue}
                      >
                        Limpar fila
                      </button>
                    )}
                  </div>

                  {upcomingTracks.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '24px 10px', opacity: 0.65, fontSize: 13 }}>
                      Nenhuma música na fila. Toque no ícone + em qualquer música para adicionar.
                    </div>
                  ) : (
                    upcomingTracks.map((t, idx) => {
                      const tCov = coverUrls[t.id] || (t.hasCover && isOnlinePc ? t.coverUrl : null);
                      return (
                        <div
                          key={`${t.id}-${idx}`}
                          className="dh-track-item"
                          draggable
                          onDragStart={() => setDragQueueIdx(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragQueueIdx !== null && dragQueueIdx !== idx) {
                              moveUpcomingTrack(dragQueueIdx, idx);
                            }
                            setDragQueueIdx(null);
                          }}
                          onDragEnd={() => setDragQueueIdx(null)}
                          style={{
                            opacity: dragQueueIdx === idx ? 0.5 : 1,
                            padding: '8px 10px',
                          }}
                        >
                          <GripVertical size={15} style={{ opacity: 0.4, flexShrink: 0, cursor: 'grab' }} />

                          <div
                            className="dh-track-art"
                            style={{ width: 42, height: 42, borderRadius: 10, cursor: 'pointer' }}
                            onClick={() => playTrack(t)}
                          >
                            {tCov ? <img src={tCov} alt="" /> : <Music size={16} color={palette.accent} />}
                          </div>

                          <div className="dh-track-meta" onClick={() => playTrack(t)}>
                            <div className="dh-track-name" style={{ fontSize: 13.5 }}>
                              {t.title}
                            </div>
                            <div className="dh-track-sub">{t.artist}</div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              className="dh-action-circle"
                              style={{ width: 30, height: 30, opacity: idx === 0 ? 0.3 : 1 }}
                              disabled={idx === 0}
                              onClick={() => moveUpcomingTrack(idx, idx - 1)}
                              title="Subir na fila"
                            >
                              <ChevronUp size={15} />
                            </button>
                            <button
                              className="dh-action-circle"
                              style={{
                                width: 30,
                                height: 30,
                                opacity: idx === upcomingTracks.length - 1 ? 0.3 : 1,
                              }}
                              disabled={idx === upcomingTracks.length - 1}
                              onClick={() => moveUpcomingTrack(idx, idx + 1)}
                              title="Descer na fila"
                            >
                              <ChevronDown size={15} />
                            </button>
                            <button
                              className="dh-action-circle"
                              style={{ width: 30, height: 30, color: '#ff7a96' }}
                              onClick={() => removeFromQueue(t.id)}
                              title="Remover da fila"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {activeSheet === 'similar' && (
                <div>
                  {similarTracks.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: 24, opacity: 0.68, fontSize: 13.5 }}>
                      Baixe mais músicas para encontrarmos combinações parecidas na sua coleção.
                    </div>
                  ) : (
                    similarTracks.map((t) => (
                      <div key={t.id} className="dh-track-item" onClick={() => playTrack(t)}>
                        <div className="dh-track-meta">
                          <div className="dh-track-name">{t.title}</div>
                          <div className="dh-track-sub">{t.artist}</div>
                        </div>
                        <Play size={16} color={palette.accent} />
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeSheet === 'playlist' && (
                <div>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    <input
                      className="dh-live-input"
                      style={{
                        background: 'rgba(255,255,255,0.08)',
                        border: '1px solid rgba(255,255,255,0.16)',
                        borderRadius: 999,
                        padding: '10px 16px',
                      }}
                      placeholder="Criar nova playlist..."
                      value={newPlName}
                      onChange={(e) => setNewPlName(e.target.value)}
                    />
                    <button
                      className="dh-pill-btn"
                      onClick={async () => {
                        if (!newPlName.trim()) return;
                        await createNewPlaylist({ name: newPlName, trackIds: [currentTrack.id] });
                        setNewPlName('');
                        setActiveSheet(null);
                      }}
                    >
                      Criar
                    </button>
                  </div>

                  {playlists.map((pl) => {
                    const inside = pl.trackIds.includes(currentTrack.id);
                    return (
                      <div
                        key={pl.id}
                        className={`dh-track-item ${inside ? 'active' : ''}`}
                        onClick={() => {
                          playP3Confirm();
                          const nextIds = inside
                            ? pl.trackIds.filter((id) => id !== currentTrack.id)
                            : [...pl.trackIds, currentTrack.id];
                          updatePlaylistTracks(pl.id, { trackIds: nextIds });
                          showToast(inside ? 'REMOVIDA' : 'SALVA EM', pl.name);
                        }}
                      >
                        <div className="dh-track-meta">
                          <div className="dh-track-name">{pl.name}</div>
                          <div className="dh-track-sub">{pl.trackIds.length} músicas</div>
                        </div>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: inside ? palette.accent : 'rgba(255,255,255,0.6)',
                          }}
                        >
                          {inside ? 'Salva ✓' : '+ Adicionar'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeSheet === 'eq' && (
                <div>
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10 }}>
                    {[
                      ['persona', 'Persona 3'],
                      ['flat', 'Normal'],
                      ['bass', 'Graves'],
                      ['vocal', 'Vocal'],
                      ['night', 'Noturno'],
                    ].map(([k, label]) => (
                      <button
                        key={k}
                        className={`dh-pill-btn ${eqPreset === k ? '' : 'ghost'}`}
                        style={{ padding: '7px 14px', fontSize: 12 }}
                        onClick={() => applyEqPreset(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, padding: '14px 4px' }}>
                    {EQ_FREQUENCIES.map((freq, idx) => (
                      <div key={freq} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: palette.accent }}>
                          {eqGains[idx] > 0 ? `+${eqGains[idx].toFixed(0)}` : eqGains[idx].toFixed(0)}
                        </span>
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={eqGains[idx]}
                          onChange={(e) => updateEqBand(idx, parseFloat(e.target.value))}
                          style={{ writingMode: 'vertical-lr', direction: 'rtl', height: 112, accentColor: palette.accent }}
                        />
                        <span style={{ fontSize: 10, opacity: 0.65 }}>
                          {freq >= 1000 ? `${freq / 1000}k` : freq}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                    <Volume2 size={17} color={palette.accent} />
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={volume}
                      onChange={(e) => setVolume(parseFloat(e.target.value))}
                      style={{ flex: 1, accentColor: palette.accent }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
