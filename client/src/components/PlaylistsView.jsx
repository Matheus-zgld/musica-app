import React, { useState, useMemo } from 'react';
import {
  Play,
  Sparkles,
  Plus,
  Trash2,
  Download,
  Heart,
  Clock,
  Flame,
  CheckCircle2,
  ArrowLeft,
  Disc3,
  X,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { getArcana } from '../lib/arcana.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

export default function PlaylistsView({ onNavigate }) {
  const {
    tracks,
    playlists,
    syncedIds,
    isOnlinePc,
    coverUrls,
    playTrack,
    createNewPlaylist,
    updatePlaylistTracks,
    deleteExistingPlaylist,
    syncTracksToPhone,
    shuffleMode,
    cycleShuffleMode,
  } = usePlayer();

  const [selectedId, setSelectedId] = useState(null); // null | 'smart:liked' | 'smart:most' | 'smart:offline' | 'smart:recent' | playlist.id
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [addingTracks, setAddingTracks] = useState(false);

  const smartCollections = useMemo(
    () => [
      {
        id: 'smart:liked',
        name: 'FAVORITAS ★',
        subtitle: 'Social Link Máximo',
        icon: Heart,
        arcanaIndex: 6,
        items: tracks.filter((t) => t.liked),
      },
      {
        id: 'smart:offline',
        name: 'COFRE OFFLINE',
        subtitle: 'Tocam sem PC e sem rede',
        icon: CheckCircle2,
        arcanaIndex: 17,
        items: tracks.filter((t) => syncedIds.has(t.id)),
      },
      {
        id: 'smart:most',
        name: 'MAIS TOCADAS',
        subtitle: 'Top rotação Dark Hour',
        icon: Flame,
        arcanaIndex: 7,
        items: [...tracks].filter((t) => (t.playCount || 0) > 0).sort((a, b) => (b.playCount || 0) - (a.playCount || 0)),
      },
      {
        id: 'smart:recent',
        name: 'RECÉM-BAIXADAS',
        subtitle: 'Últimas chegadas na pasta',
        icon: Clock,
        arcanaIndex: 18,
        items: [...tracks].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 30),
      },
    ],
    [tracks, syncedIds]
  );

  const activeSmart = smartCollections.find((c) => c.id === selectedId) || null;
  const activeCustom = playlists.find((p) => p.id === selectedId) || null;

  const activeItems = useMemo(() => {
    if (activeSmart) return activeSmart.items;
    if (activeCustom) {
      return activeCustom.trackIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
    }
    return [];
  }, [activeSmart, activeCustom, tracks]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = await createNewPlaylist({ name: newName, description: newDesc });
    setNewName('');
    setNewDesc('');
    setCreating(false);
    if (pl) setSelectedId(pl.id);
  };

  const playSmartShuffle = (list) => {
    if (!list.length) return;
    playP3Confirm();
    if (shuffleMode === 'off') {
      cycleShuffleMode();
      setTimeout(() => cycleShuffleMode(), 50);
    } else if (shuffleMode === 'normal') {
      cycleShuffleMode();
    }
    playTrack(list[Math.floor(Math.random() * list.length)], list);
    onNavigate('player');
  };

  // DETAIL VIEW FOR A SELECTED PLAYLIST OR SMART COLLECTION
  if (activeSmart || activeCustom) {
    const title = activeSmart ? activeSmart.name : activeCustom.name;
    const subtitle = activeSmart ? activeSmart.subtitle : activeCustom.description || 'Playlist personalizada';
    const arc = getArcana(activeSmart ? activeSmart.arcanaIndex : activeCustom.arcanaIndex);
    const unsyncedCount = activeItems.filter((t) => !syncedIds.has(t.id)).length;

    return (
      <div className="p3-view-scroll">
        <button
          className="p3-btn secondary"
          style={{ marginBottom: 10 }}
          onClick={() => {
            playP3Tick();
            setSelectedId(null);
            setAddingTracks(false);
          }}
        >
          <ArrowLeft size={14} />
          <span>VOLTAR</span>
        </button>

        <div className="p3-view-hero">
          <div className="p3-view-hero-bg" style={{ backgroundImage: "url('/assets/p3/allout.jpg')" }} />
          <div className="p3-view-hero-content">
            <div className="p3-ribbon-quote">
              <span>
                ARCANA {arc.numeral} · {arc.name} · {activeItems.length} FAIXA(S)
              </span>
            </div>
            <h1 className="p3-hero-title">{title}</h1>
            <p style={{ margin: '4px 0 12px', fontSize: 12.5, color: '#d7f7ff' }}>{subtitle}</p>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="p3-btn"
                disabled={activeItems.length === 0}
                onClick={() => {
                  playP3Confirm();
                  playTrack(activeItems[0], activeItems);
                  onNavigate('player');
                }}
              >
                <Play size={14} fill="currentColor" />
                <span>TOCAR TUDO</span>
              </button>

              <button
                className="p3-btn secondary"
                disabled={activeItems.length === 0}
                onClick={() => playSmartShuffle(activeItems)}
              >
                <Sparkles size={14} />
                <span>SMART SHUFFLE</span>
              </button>

              {isOnlinePc && unsyncedCount > 0 && (
                <button className="p3-btn secondary" onClick={() => syncTracksToPhone(activeItems)}>
                  <Download size={14} />
                  <span>FIXAR OFFLINE ({unsyncedCount})</span>
                </button>
              )}

              {activeCustom && (
                <button
                  className="p3-btn secondary"
                  onClick={() => {
                    playP3Tick();
                    setAddingTracks((v) => !v);
                  }}
                >
                  <Plus size={14} />
                  <span>{addingTracks ? 'CONCLUIR' : 'ADICIONAR FAIXAS'}</span>
                </button>
              )}

              {activeCustom && (
                <button
                  className="p3-btn danger"
                  onClick={() => {
                    if (window.confirm(`Apagar playlist "${activeCustom.name}"?`)) {
                      deleteExistingPlaylist(activeCustom.id);
                      setSelectedId(null);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* TRACK PICKER TO ADD TO CUSTOM PLAYLIST */}
        {activeCustom && addingTracks && (
          <div className="p3-panel">
            <div className="p3-panel-title">SELECIONAR MÚSICAS PARA {activeCustom.name}</div>
            {tracks.map((t) => {
              const inside = activeCustom.trackIds.includes(t.id);
              return (
                <div
                  key={t.id}
                  className={`p3-track-row ${inside ? 'playing' : ''}`}
                  onClick={() => {
                    const nextIds = inside
                      ? activeCustom.trackIds.filter((id) => id !== t.id)
                      : [...activeCustom.trackIds, t.id];
                    updatePlaylistTracks(activeCustom.id, { trackIds: nextIds });
                  }}
                >
                  <div className="p3-track-body">
                    <div className="p3-track-title">{t.title}</div>
                    <div className="p3-track-sub">{t.artist}</div>
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: inside ? '#80ffb7' : 'var(--p3-cyan)' }}>
                    {inside ? '✓ INCLUÍDA' : '+ ADD'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* TRACKS IN PLAYLIST */}
        {activeItems.length === 0 ? (
          <div className="p3-panel" style={{ textAlign: 'center', padding: 24, opacity: 0.8 }}>
            Nenhuma música nesta playlist ainda.
          </div>
        ) : (
          activeItems.map((t, idx) => {
            const cov = coverUrls[t.id] || (t.hasCover && isOnlinePc ? t.coverUrl : null);
            return (
              <div key={`${t.id}-${idx}`} className="p3-track-row">
                <div
                  className="p3-track-cover"
                  onClick={() => {
                    playTrack(t, activeItems);
                    onNavigate('player');
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {cov ? <img src={cov} alt={t.title} /> : <Disc3 size={20} color="var(--p3-cyan)" />}
                </div>
                <div
                  className="p3-track-body"
                  onClick={() => {
                    playTrack(t, activeItems);
                    onNavigate('player');
                  }}
                >
                  <div className="p3-track-title">{t.title}</div>
                  <div className="p3-track-sub">
                    <span>{t.artist}</span>
                    {syncedIds.has(t.id) && <span style={{ color: '#80ffb7' }}>· OFFLINE ✓</span>}
                  </div>
                </div>
                {activeCustom && (
                  <button
                    className="p3-ctrl-btn"
                    style={{ width: 32, height: 32, color: '#ff809a' }}
                    onClick={() =>
                      updatePlaylistTracks(activeCustom.id, {
                        trackIds: activeCustom.trackIds.filter((id) => id !== t.id),
                      })
                    }
                    title="Remover da playlist"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  }

  // MAIN PLAYLISTS OVERVIEW
  return (
    <div className="p3-view-scroll">
      <div className="p3-view-hero">
        <div className="p3-view-hero-bg" style={{ backgroundImage: "url('/assets/p3/allout.jpg')" }} />
        <div className="p3-view-hero-content">
          <div className="p3-ribbon-quote">
            <span>SOCIAL LINK // COLEÇÕES &amp; MIXES</span>
          </div>
          <h1 className="p3-hero-title">PLAYLISTS</h1>
          <div style={{ marginTop: 10 }}>
            <button
              className="p3-btn"
              onClick={() => {
                playP3Tick();
                setCreating((c) => !c);
              }}
            >
              <Plus size={15} />
              <span>NOVA PLAYLIST</span>
            </button>
          </div>
        </div>
      </div>

      {creating && (
        <form className="p3-panel" onSubmit={handleCreate}>
          <div className="p3-panel-title">CRIAR NOVA PLAYLIST</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              className="p3-search-input"
              style={{ background: 'rgba(0, 10, 36, 0.9)', border: '1.5px solid var(--p3-cyan)', padding: '9px 12px' }}
              placeholder="Nome da playlist (ex: Tartarus Gym, Lo-Fi Noite...)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <input
              className="p3-search-input"
              style={{ background: 'rgba(0, 10, 36, 0.9)', border: '1px solid rgba(0,229,255,0.4)', padding: '8px 12px' }}
              placeholder="Descrição opcional"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="p3-btn">
                <span>CRIAR</span>
              </button>
              <button type="button" className="p3-btn secondary" onClick={() => setCreating(false)}>
                <span>CANCELAR</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* SMART AUTO-COLLECTIONS GRID */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: 10,
          marginBottom: 16,
        }}
      >
        {smartCollections.map((col) => {
          const Icon = col.icon;
          const arc = getArcana(col.arcanaIndex);
          return (
            <button
              key={col.id}
              className="p3-panel"
              style={{
                textAlign: 'left',
                marginBottom: 0,
                cursor: 'pointer',
                borderLeft: '4px solid var(--p3-cyan)',
              }}
              onClick={() => {
                playP3Confirm();
                setSelectedId(col.id);
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Icon size={20} color="var(--p3-cyan)" />
                <span style={{ fontFamily: 'Georgia, serif', fontSize: 12, color: 'var(--p3-cyan)' }}>
                  {arc.numeral}
                </span>
              </div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 19, letterSpacing: '0.03em' }}>
                {col.name}
              </div>
              <div style={{ fontSize: 11, color: '#a8e8ff' }}>
                {col.items.length} música(s)
              </div>
            </button>
          );
        })}
      </div>

      {/* CUSTOM USER PLAYLISTS */}
      <div className="p3-panel-title" style={{ marginTop: 4 }}>
        SUAS PLAYLISTS ({playlists.length})
      </div>
      {playlists.map((pl) => {
        const arc = getArcana(pl.arcanaIndex);
        const firstTrack = tracks.find((t) => pl.trackIds.includes(t.id));
        const cov = firstTrack
          ? coverUrls[firstTrack.id] || (firstTrack.hasCover && isOnlinePc ? firstTrack.coverUrl : null)
          : null;
        return (
          <div
            key={pl.id}
            className="p3-track-row"
            style={{ cursor: 'pointer' }}
            onClick={() => {
              playP3Confirm();
              setSelectedId(pl.id);
            }}
          >
            <div className="p3-track-cover">
              {cov ? <img src={cov} alt={pl.name} /> : <Disc3 size={22} color="var(--p3-cyan)" />}
              <span className="p3-track-arcana-mini">{arc.numeral}</span>
            </div>
            <div className="p3-track-body">
              <div className="p3-track-title">{pl.name}</div>
              <div className="p3-track-sub">
                <span>{pl.trackIds.length} faixa(s)</span>
                {pl.description && <span>· {pl.description}</span>}
              </div>
            </div>
            <Play size={18} color="var(--p3-cyan)" />
          </div>
        );
      })}
    </div>
  );
}
