import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  Sparkles,
  Heart,
  ListPlus,
  Plus,
  Trash2,
  Music,
  X,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Disc3,
  Search,
  Pencil,
  Check,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { extractCoverPalette, DEFAULT_P3_PALETTE } from '../lib/colorPalette.js';
import { searchLibraryTracks } from '../lib/fuzzySearch.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

function fmtDur(s) {
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function FolderDetailView({ folder, onOpenPlayer, onBack, onOpenSearch }) {
  const {
    tracks,
    playlists,
    currentTrack,
    currentTrackId,
    activeSourceKey,
    isPlaying,
    isOnlinePc,
    coverUrls,
    playTrack,
    togglePlayPause,
    startSmartShuffleOn,
    toggleLike,
    addToQueueNext,
    updatePlaylistTracks,
    deleteExistingPlaylist,
    deleteTrackFromLibrary,
  } = usePlayer();

  const [pickingTracks, setPickingTracks] = useState(false);
  const [confirmDeletePl, setConfirmDeletePl] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [dragIdx, setDragIdx] = useState(null);
  const [movedAnim, setMovedAnim] = useState({ id: null, dir: null, key: 0 });

  // Dynamic cover palette + cross-fading cover background state
  const [palette, setPalette] = useState(DEFAULT_P3_PALETTE);
  const [prevPalette, setPrevPalette] = useState(null);
  const [prevCoverBg, setPrevCoverBg] = useState(null);
  const [fadeKey, setFadeKey] = useState(0);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const coverRef = useRef(null);

  const customPlaylist = folder?.type === 'playlist' ? playlists.find((p) => p.id === folder.id) : null;
  const thisSourceKey = customPlaylist ? `playlist:${customPlaylist.id}` : folder?.type || 'all';

  // Reset local search & rename editor when switching folders
  useEffect(() => {
    setFilterQuery('');
    setEditingName(false);
  }, [thisSourceKey]);

  const items = useMemo(() => {
    if (!folder) return [];
    if (folder.type === 'all') return tracks;
    if (folder.type === 'liked') return tracks.filter((t) => t.liked);
    if (folder.type === 'most') {
      return [...tracks]
        .filter((t) => (t.playCount || 0) > 0)
        .sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
    }
    if (customPlaylist) {
      return customPlaylist.trackIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
    }
    return [];
  }, [folder, tracks, customPlaylist]);

  // Instant local fuzzy search inside this playlist only (never hits download API!)
  const visibleItems = useMemo(() => {
    if (!filterQuery.trim()) return items;
    return searchLibraryTracks(items, filterQuery.trim());
  }, [items, filterQuery]);

  // Vinyl spins ONLY if the currently playing track was launched from THIS exact playlist!
  const isCurrentInCollection = Boolean(
    currentTrackId && activeSourceKey === thisSourceKey && items.some((t) => t.id === currentTrackId)
  );
  const isVinylSpinning = isPlaying && isCurrentInCollection;

  // Vinyl cover = currently playing track (if from this collection) or the first track's cover
  const vinylTrack = isCurrentInCollection ? currentTrack : items[0] || null;
  const vinylCover = vinylTrack
    ? coverUrls[vinylTrack.id] || (vinylTrack.hasCover && isOnlinePc ? vinylTrack.coverUrl : null)
    : null;

  // Smoothly cross-fade both the cover backdrop AND the extracted color palette whenever vinylCover changes!
  useEffect(() => {
    let active = true;
    const prevCov = coverRef.current;
    coverRef.current = vinylCover;

    const applyTheme = (nextPal) => {
      if (!active || !nextPal) return;
      const changedPal =
        nextPal.accent !== paletteRef.current.accent || nextPal.deep !== paletteRef.current.deep;
      const changedCov = prevCov !== vinylCover;
      if (!changedPal && !changedCov) return;

      setPrevCoverBg(prevCov);
      setPrevPalette(paletteRef.current);
      setPalette(nextPal);
      setFadeKey((k) => k + 1);
    };

    if (!vinylCover) {
      applyTheme(DEFAULT_P3_PALETTE);
      return;
    }

    extractCoverPalette(vinylCover).then(applyTheme);
    return () => {
      active = false;
    };
  }, [vinylCover]);

  const handleVinylCenterClick = (e) => {
    e.stopPropagation();
    if (items.length === 0) {
      playP3Tick();
      onOpenSearch();
      return;
    }
    if (isCurrentInCollection) {
      playP3Tick();
      togglePlayPause();
    } else {
      playP3Confirm();
      playTrack(items[0], items, thisSourceKey);
    }
  };

  const reorderCustomPlaylist = (fromIdx, toIdx) => {
    if (!customPlaylist || fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    if (fromIdx >= items.length || toIdx >= items.length) return;
    const nextIds = items.map((t) => t.id);
    const [movedId] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, movedId);

    playP3Tick();
    setMovedAnim((prev) => ({
      id: movedId,
      dir: toIdx < fromIdx ? 'up' : 'down',
      key: prev.key + 1,
    }));
    updatePlaylistTracks(customPlaylist.id, { trackIds: nextIds });
  };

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
    <div className="dh-playlist-screen" style={dynamicThemeVars}>
      {/* MINIMALIST DYNAMIC COVER BACKDROP WITH SILKY CROSS-FADE */}
      <div className="dh-pl-backdrop-wrap" aria-hidden="true">
        {prevCoverBg && fadeKey > 0 && (
          <div
            key={`cov-prev-${fadeKey}`}
            className="dh-pl-bg-cover prev"
            style={{ backgroundImage: `url("${prevCoverBg}")` }}
          />
        )}
        {vinylCover && (
          <div
            key={`cov-curr-${fadeKey}`}
            className="dh-pl-bg-cover curr"
            style={{ backgroundImage: `url("${vinylCover}")` }}
          />
        )}

        {/* Liquid Palette Atmospheric Tint Cross-Fade */}
        {prevPalette && fadeKey > 0 && (
          <div
            key={`pal-prev-${fadeKey}`}
            className="dh-pl-bg-tint prev"
            style={{
              background: `radial-gradient(ellipse 95% 58% at 50% 16%, rgba(${prevPalette.accentRgb}, 0.42) 0%, rgba(${prevPalette.tintRgb}, 0.72) 48%, rgba(${prevPalette.deepRgb}, 0.96) 86%, #03060f 100%)`,
            }}
          />
        )}
        <div
          key={`pal-curr-${fadeKey}`}
          className="dh-pl-bg-tint curr"
          style={{
            background: `radial-gradient(ellipse 95% 58% at 50% 16%, rgba(${palette.accentRgb}, 0.42) 0%, rgba(${palette.tintRgb}, 0.72) 48%, rgba(${palette.deepRgb}, 0.96) 86%, #03060f 100%)`,
          }}
        />
      </div>

      {/* SCROLLABLE CONTENT ABOVE THE DYNAMIC BACKDROP */}
      <div
        className="dh-scroll dh-pl-scroll"
        style={{ animation: 'dhSpringUp 0.34s cubic-bezier(0.22, 1, 0.36, 1) both' }}
      >
        {/* INTERACTIVE SPINNING VINYL TURNTABLE HERO */}
        <div className="dh-vinyl-hero">
          <div
            className={`dh-turntable-wrap ${isVinylSpinning ? 'spinning' : ''}`}
            onClick={() => {
              if (isCurrentInCollection) {
                playP3Confirm();
                onOpenPlayer();
              }
            }}
            style={{ cursor: isCurrentInCollection ? 'pointer' : 'default' }}
            title={isCurrentInCollection ? 'Toque no disco para abrir o Player' : ''}
          >
            <div className="dh-vinyl-glow dynamic" />

            {/* Spinning Black Vinyl Record with Album Cover in Center */}
            <div className="dh-vinyl-disc">
              <div className="dh-vinyl-label dynamic">
                {vinylCover ? (
                  <img src={vinylCover} alt={vinylTrack?.title || ''} />
                ) : (
                  <Disc3 size={34} color="var(--pl-accent)" />
                )}
              </div>
            </div>

            {/* Interactive Play/Pause Button right in the middle of the Vinyl */}
            <button
              className="dh-vinyl-center-btn dynamic"
              onClick={handleVinylCenterClick}
              title={isVinylSpinning ? 'Pausar vinil' : 'Tocar playlist'}
            >
              {isVinylSpinning ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" style={{ marginLeft: 2 }} />
              )}
            </button>

            {/* Metallic Persona Turntable Tonearm */}
            <div className="dh-tonearm" aria-hidden="true">
              <div className="dh-tonearm-pivot dynamic" />
              <div className="dh-tonearm-rod" />
              <div className="dh-tonearm-head dynamic" />
            </div>
          </div>

          {customPlaylist && editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = nameDraft.trim();
                if (clean && clean !== customPlaylist.name) {
                  playP3Confirm();
                  updatePlaylistTracks(customPlaylist.id, { name: clean });
                }
                setEditingName(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                maxWidth: 320,
                marginBottom: 8,
              }}
            >
              <div className="dh-pl-filter-wrap" style={{ flex: 1, marginBottom: 0, height: 42 }}>
                <input
                  className="dh-pl-filter-input"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Novo nome da playlist..."
                  autoFocus
                  maxLength={60}
                />
              </div>
              <button
                type="submit"
                className="dh-action-circle"
                style={{ width: 38, height: 38, background: palette.accent, color: '#040d24', borderColor: palette.accent }}
                title="Salvar nome"
              >
                <Check size={17} />
              </button>
              <button
                type="button"
                className="dh-action-circle"
                style={{ width: 38, height: 38 }}
                onClick={() => setEditingName(false)}
                title="Cancelar"
              >
                <X size={16} />
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 4 }}>
              <h1
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 'clamp(30px, 9vw, 42px)',
                  lineHeight: 0.96,
                  margin: 0,
                  letterSpacing: '0.02em',
                  textTransform: 'uppercase',
                  textAlign: 'center',
                }}
              >
                {customPlaylist ? customPlaylist.name : folder?.title || 'Playlist'}
              </h1>
              {customPlaylist && (
                <button
                  className="dh-action-circle"
                  style={{ width: 32, height: 32, flexShrink: 0 }}
                  onClick={() => {
                    playP3Tick();
                    setNameDraft(customPlaylist.name);
                    setEditingName(true);
                  }}
                  title="Renomear playlist"
                >
                  <Pencil size={14} />
                </button>
              )}
            </div>
          )}

          <div style={{ fontSize: 12.5, color: 'rgba(225, 240, 255, 0.8)', marginBottom: 14, textAlign: 'center' }}>
            {isVinylSpinning && currentTrack
              ? `Tocando: ${currentTrack.title} · ${currentTrack.artist}`
              : items.length === 1
              ? '1 música'
              : `${items.length} músicas`}
          </div>

          {/* Action Pills */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              className="dh-pill-btn ghost"
              disabled={items.length === 0}
              onClick={() => {
                startSmartShuffleOn(items, thisSourceKey);
                onOpenPlayer();
              }}
            >
              <Sparkles size={15} color={palette.accent} />
              <span>Inteligente</span>
            </button>

            {customPlaylist && (
              <button
                className="dh-pill-btn ghost"
                onClick={() => {
                  playP3Tick();
                  setPickingTracks((v) => !v);
                }}
              >
                <Plus size={15} />
                <span>{pickingTracks ? 'Pronto' : 'Adicionar'}</span>
              </button>
            )}

            {customPlaylist && (
              <button
                className={confirmDeletePl ? 'dh-pill-btn' : 'dh-action-circle'}
                style={
                  confirmDeletePl
                    ? { background: '#ff1e4d', color: '#ffffff', boxShadow: '0 6px 20px rgba(255,30,77,0.45)' }
                    : { color: '#ff6b8b' }
                }
                onClick={async () => {
                  if (!confirmDeletePl) {
                    playP3Tick();
                    setConfirmDeletePl(true);
                    setTimeout(() => setConfirmDeletePl(false), 3500);
                    return;
                  }
                  await deleteExistingPlaylist(customPlaylist.id);
                  onBack();
                }}
                title="Apagar playlist"
              >
                <Trash2 size={15} />
                {confirmDeletePl && <span>Confirmar?</span>}
              </button>
            )}
          </div>
        </div>

        {/* ADD TRACKS PICKER FOR CUSTOM PLAYLIST */}
        {customPlaylist && pickingTracks && (
          <div
            style={{
              background: 'rgba(8, 16, 40, 0.86)',
              border: `1px solid rgba(${palette.accentRgb}, 0.42)`,
              borderRadius: 22,
              padding: 14,
              marginBottom: 18,
            }}
          >
            <div className="dh-section-label" style={{ marginTop: 0 }}>
              TOQUE PARA INCLUIR OU REMOVER
            </div>
            {tracks.map((t) => {
              const inside = customPlaylist.trackIds.includes(t.id);
              return (
                <div
                  key={t.id}
                  className={`dh-track-item ${inside ? 'active-pl' : ''}`}
                  onClick={() => {
                    playP3Tick();
                    const nextIds = inside
                      ? customPlaylist.trackIds.filter((id) => id !== t.id)
                      : [...customPlaylist.trackIds, t.id];
                    updatePlaylistTracks(customPlaylist.id, { trackIds: nextIds });
                  }}
                >
                  <div className="dh-track-meta">
                    <div className="dh-track-name">{t.title}</div>
                    <div className="dh-track-sub">{t.artist}</div>
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: inside ? palette.accent : 'rgba(255,255,255,0.5)' }}>
                    {inside ? '✓' : '+'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* LOCAL IN-PLAYLIST SEARCH BAR (instant offline fuzzy filter — does NOT search online downloads!) */}
        {items.length > 0 && (
          <div className="dh-pl-filter-wrap">
            <Search size={16} color={palette.accent} />
            <input
              className="dh-pl-filter-input"
              placeholder="Buscar música nesta playlist..."
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                style={{ color: 'rgba(255,255,255,0.65)', padding: 4 }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        {/* PLAYLIST TRACK LIST WITH SILKY REORDER ANIMATION */}
        {items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 12px', opacity: 0.75 }}>
            <Music size={34} color={palette.accent} style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>Esta playlist ainda está vazia</div>
            {customPlaylist ? (
              <button className="dh-pill-btn" onClick={() => setPickingTracks(true)}>
                <Plus size={15} />
                <span>Adicionar Músicas</span>
              </button>
            ) : (
              <button className="dh-pill-btn" onClick={onOpenSearch}>
                <span>Pesquisar e Baixar</span>
              </button>
            )}
          </div>
        ) : visibleItems.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '26px 12px', opacity: 0.72, fontSize: 13.5 }}>
            Nenhuma música encontrada nesta playlist para &quot;{filterQuery.trim()}&quot;.
          </div>
        ) : (
          visibleItems.map((track, idx) => {
            const cov = coverUrls[track.id] || (track.hasCover && isOnlinePc ? track.coverUrl : null);
            const isCurrentInThisPl = track.id === currentTrackId && activeSourceKey === thisSourceKey;
            const isFiltering = Boolean(filterQuery.trim());
            const canReorder = Boolean(customPlaylist) && !isFiltering;
            const animClass =
              movedAnim.id === track.id ? (movedAnim.dir === 'up' ? 'moved-up' : 'moved-down') : '';

            return (
              <div
                key={`${track.id}-${movedAnim.id === track.id ? movedAnim.key : 0}`}
                className={`dh-track-item ${isCurrentInThisPl ? 'active-pl' : ''} ${animClass}`}
                draggable={canReorder}
                onDragStart={() => canReorder && setDragIdx(idx)}
                onDragOver={(e) => canReorder && e.preventDefault()}
                onDrop={() => {
                  if (canReorder && dragIdx !== null && dragIdx !== idx) {
                    reorderCustomPlaylist(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                style={{ opacity: dragIdx === idx ? 0.5 : 1 }}
              >
                {canReorder && (
                  <GripVertical size={15} style={{ opacity: 0.38, flexShrink: 0, cursor: 'grab' }} />
                )}

                <div
                  className="dh-track-art"
                  onClick={() => {
                    playP3Confirm();
                    if (isCurrentInThisPl) {
                      onOpenPlayer();
                    } else {
                      playTrack(track, items, thisSourceKey);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {cov ? <img src={cov} alt="" loading="lazy" /> : <Music size={19} color={palette.accent} />}
                </div>

                <div
                  className="dh-track-meta"
                  onClick={() => {
                    playP3Confirm();
                    if (isCurrentInThisPl) {
                      onOpenPlayer();
                    } else {
                      playTrack(track, items, thisSourceKey);
                    }
                  }}
                >
                  <div className="dh-track-name">
                    {isCurrentInThisPl && isPlaying ? '▶ ' : ''}
                    {track.title}
                  </div>
                  <div className="dh-track-sub">
                    {track.artist} {track.duration ? `· ${fmtDur(track.duration)}` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {customPlaylist ? (
                    <>
                      {!isFiltering && (
                        <>
                          <button
                            className="dh-action-circle"
                            style={{ width: 30, height: 30, opacity: idx === 0 ? 0.28 : 1 }}
                            disabled={idx === 0}
                            onClick={() => reorderCustomPlaylist(idx, idx - 1)}
                            title="Subir na playlist"
                          >
                            <ChevronUp size={15} />
                          </button>
                          <button
                            className="dh-action-circle"
                            style={{ width: 30, height: 30, opacity: idx === items.length - 1 ? 0.28 : 1 }}
                            disabled={idx === items.length - 1}
                            onClick={() => reorderCustomPlaylist(idx, idx + 1)}
                            title="Descer na playlist"
                          >
                            <ChevronDown size={15} />
                          </button>
                        </>
                      )}
                      <button
                        className="dh-action-circle"
                        style={{ width: 30, height: 30, color: '#ff8da6' }}
                        onClick={() =>
                          updatePlaylistTracks(customPlaylist.id, {
                            trackIds: customPlaylist.trackIds.filter((id) => id !== track.id),
                          })
                        }
                        title="Remover da playlist"
                      >
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className={`dh-action-circle ${track.liked ? 'liked' : ''}`}
                        style={{ width: 34, height: 34 }}
                        onClick={() => toggleLike(track.id)}
                      >
                        <Heart size={15} fill={track.liked ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        className="dh-action-circle"
                        style={{ width: 34, height: 34 }}
                        onClick={() => addToQueueNext(track)}
                        title="Tocar a seguir"
                      >
                        <ListPlus size={15} />
                      </button>
                      {isOnlinePc && (
                        <button
                          className="dh-action-circle"
                          style={{ width: 32, height: 32, color: 'rgba(255,140,165,0.65)' }}
                          onClick={() => {
                            if (window.confirm(`Remover "${track.title}"?`)) deleteTrackFromLibrary(track);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
