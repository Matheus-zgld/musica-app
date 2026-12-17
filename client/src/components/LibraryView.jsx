import React, { useState, useMemo } from 'react';
import {
  Search,
  Sparkles,
  Play,
  Heart,
  Download,
  CheckCircle2,
  ListPlus,
  Disc3,
  X,
  ArrowUpDown,
  WifiOff,
  Trash2,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { searchLibraryTracks } from '../lib/fuzzySearch.js';
import { getArcana } from '../lib/arcana.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

function fmtDur(s) {
  if (!s) return '--:--';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function LibraryView({ onNavigate }) {
  const {
    tracks,
    currentTrackId,
    isPlaying,
    isOnlinePc,
    syncedIds,
    coverUrls,
    playTrack,
    toggleLike,
    addToQueueNext,
    syncTracksToPhone,
    unpinTrackOffline,
    shuffleMode,
    cycleShuffleMode,
    refreshFromServer,
    showToast,
  } = usePlayer();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all'); // all | offline | liked | artist
  const [selectedArtist, setSelectedArtist] = useState(null);
  const [sortBy, setSortBy] = useState('recent'); // recent | title | artist | plays

  // Unique artists list for quick browsing
  const artists = useMemo(() => {
    const map = new Map();
    for (const t of tracks) {
      const a = t.artist || 'Desconhecido';
      map.set(a, (map.get(a) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24);
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    let list = query.trim() ? searchLibraryTracks(tracks, query) : [...tracks];

    if (filter === 'offline') list = list.filter((t) => syncedIds.has(t.id));
    else if (filter === 'liked') list = list.filter((t) => t.liked);
    else if (filter === 'artist' && selectedArtist) {
      list = list.filter((t) => (t.artist || 'Desconhecido') === selectedArtist);
    }

    if (!query.trim()) {
      if (sortBy === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
      else if (sortBy === 'artist') list.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
      else if (sortBy === 'plays') list.sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
      else list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    }
    return list;
  }, [tracks, query, filter, selectedArtist, sortBy, syncedIds]);

  const startSmartPlay = () => {
    if (filteredTracks.length === 0) return;
    playP3Confirm();
    if (shuffleMode !== 'smart') {
      // Ensure smart shuffle turns on
      if (shuffleMode === 'off') {
        cycleShuffleMode();
        setTimeout(() => cycleShuffleMode(), 50);
      } else if (shuffleMode === 'normal') {
        cycleShuffleMode();
      }
    }
    const randomStart = filteredTracks[Math.floor(Math.random() * filteredTracks.length)];
    playTrack(randomStart, filteredTracks);
    onNavigate('player');
  };

  const handleDeleteFromPc = async (e, track) => {
    e.stopPropagation();
    if (!isOnlinePc) return;
    if (!window.confirm(`Remover "${track.title}" da pasta do PC?`)) return;
    const res = await fetch(`/api/tracks/${encodeURIComponent(track.id)}?deleteFile=true`, { method: 'DELETE' });
    if (res.ok) {
      await unpinTrackOffline(track.id);
      await refreshFromServer({ silent: true });
      showToast('ARQUIVO REMOVIDO', track.title);
    }
  };

  return (
    <div className="p3-view-scroll">
      {/* HERO BANNER WITH TRAIN.JPG */}
      <div className="p3-view-hero">
        <div
          className="p3-view-hero-bg"
          style={{ backgroundImage: "url('/assets/p3/train.jpg')", backgroundPosition: 'center 25%' }}
        />
        <div className="p3-view-hero-content">
          <div className="p3-ribbon-quote">
            <span>{isOnlinePc ? 'PC CONECTADO · PASTA MONITORADA' : 'MODO OFFLINE · SEM REDE'}</span>
          </div>
          <h1 className="p3-hero-title">BIBLIOTECA</h1>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button
              className="p3-btn"
              disabled={filteredTracks.length === 0}
              onClick={() => {
                playP3Confirm();
                playTrack(filteredTracks[0], filteredTracks);
                onNavigate('player');
              }}
            >
              <Play size={14} fill="currentColor" />
              <span>TOCAR ({filteredTracks.length})</span>
            </button>
            <button className="p3-btn secondary" disabled={filteredTracks.length === 0} onClick={startSmartPlay}>
              <Sparkles size={14} />
              <span>SMART SHUFFLE</span>
            </button>
          </div>
        </div>
      </div>

      {/* FUZZY SEARCH BAR (works 100% offline, accent/typo tolerant!) */}
      <div className="p3-search-box">
        <Search size={18} color="var(--p3-cyan)" />
        <input
          className="p3-search-input"
          placeholder="Buscar por música, cantor, álbum, gênero ou parecido..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button onClick={() => setQuery('')} style={{ color: 'var(--p3-cyan)', padding: 4 }}>
            <X size={16} />
          </button>
        )}
      </div>

      {/* FILTER CHIPS */}
      <div className="p3-pill-row">
        {[
          ['all', `TODAS (${tracks.length})`],
          ['offline', `OFFLINE (${syncedIds.size})`],
          ['liked', `FAVORITAS (${tracks.filter((t) => t.liked).length})`],
          ['artist', 'POR ARTISTA'],
        ].map(([id, label]) => (
          <button
            key={id}
            className={`p3-pill ${filter === id ? 'active' : ''}`}
            onClick={() => {
              playP3Tick();
              setFilter(id);
              if (id !== 'artist') setSelectedArtist(null);
            }}
          >
            <span>{label}</span>
          </button>
        ))}

        <button
          className="p3-pill"
          onClick={() => {
            playP3Tick();
            const order = ['recent', 'title', 'artist', 'plays'];
            setSortBy(order[(order.indexOf(sortBy) + 1) % order.length]);
          }}
        >
          <span>
            <ArrowUpDown size={12} />
            {sortBy === 'recent' ? 'RECENTES' : sortBy === 'title' ? 'A–Z' : sortBy === 'artist' ? 'ARTISTA' : 'MAIS TOCADAS'}
          </span>
        </button>
      </div>

      {/* ARTIST CHIPS WHEN FILTERING BY ARTIST */}
      {filter === 'artist' && artists.length > 0 && (
        <div className="p3-pill-row" style={{ marginTop: -2 }}>
          {artists.map(([name, count]) => (
            <button
              key={name}
              className={`p3-pill ${selectedArtist === name ? 'active' : ''}`}
              onClick={() => {
                playP3Tick();
                setSelectedArtist(selectedArtist === name ? null : name);
              }}
            >
              <span>
                {name} ({count})
              </span>
            </button>
          ))}
        </div>
      )}

      {/* TRACK LIST */}
      {filteredTracks.length === 0 ? (
        <div className="p3-panel" style={{ textAlign: 'center', padding: '28px 16px' }}>
          <Disc3 size={38} color="var(--p3-cyan)" style={{ marginBottom: 8 }} />
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, marginBottom: 6 }}>
            {tracks.length === 0 ? 'SUA PASTA ESTÁ VAZIA' : 'NENHUM RESULTADO ENCONTRADO'}
          </div>
          <p style={{ fontSize: 13, color: '#bfefff', marginBottom: 14 }}>
            {tracks.length === 0
              ? 'Use a aba BAIXAR para pesquisar qualquer música pela API e salvar direto na pasta do PC!'
              : 'Tente digitar parte do nome da música, cantor ou limpe os filtros.'}
          </p>
          {tracks.length === 0 && (
            <button className="p3-btn" onClick={() => onNavigate('discover')}>
              <Download size={15} />
              <span>IR PARA BAIXAR</span>
            </button>
          )}
        </div>
      ) : (
        filteredTracks.map((track) => {
          const isCurrent = track.id === currentTrackId;
          const isOffline = syncedIds.has(track.id);
          const playableNow = isOffline || isOnlinePc;
          const cov = coverUrls[track.id] || (track.hasCover && isOnlinePc ? track.coverUrl : null);
          const arc = getArcana(track.arcanaIndex);

          return (
            <div
              key={track.id}
              className={`p3-track-row ${isCurrent ? 'playing' : ''}`}
              style={{ opacity: playableNow ? 1 : 0.52 }}
            >
              <div
                className="p3-track-cover"
                onClick={() => {
                  playTrack(track, filteredTracks);
                  onNavigate('player');
                }}
                style={{ cursor: 'pointer' }}
              >
                {cov ? <img src={cov} alt={track.title} loading="lazy" /> : <Disc3 size={22} color="var(--p3-cyan)" />}
                <span className="p3-track-arcana-mini">{arc.numeral}</span>
              </div>

              <div
                className="p3-track-body"
                onClick={() => {
                  playTrack(track, filteredTracks);
                  onNavigate('player');
                }}
              >
                <div className="p3-track-title">
                  {isCurrent && isPlaying ? '▶ ' : ''}
                  {track.title}
                </div>
                <div className="p3-track-sub">
                  <span>{track.artist}</span>
                  <span>· {fmtDur(track.duration)}</span>
                  {track.genre && <span>· {track.genre}</span>}
                  {!playableNow && (
                    <span style={{ color: '#ff809a', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <WifiOff size={10} /> só no PC
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  className="p3-ctrl-btn"
                  style={{ width: 32, height: 32, color: track.liked ? 'var(--p3-crimson)' : 'rgba(255,255,255,0.6)' }}
                  onClick={() => toggleLike(track.id)}
                  title="Favoritar"
                >
                  <Heart size={16} fill={track.liked ? 'currentColor' : 'none'} />
                </button>

                <button
                  className="p3-ctrl-btn"
                  style={{ width: 32, height: 32, color: 'rgba(255,255,255,0.75)' }}
                  onClick={() => addToQueueNext(track)}
                  title="Tocar a seguir"
                >
                  <ListPlus size={16} />
                </button>

                <button
                  className="p3-ctrl-btn"
                  style={{ width: 32, height: 32, color: isOffline ? '#80ffb7' : 'var(--p3-cyan)' }}
                  onClick={() => (isOffline ? unpinTrackOffline(track.id) : syncTracksToPhone([track]))}
                  title={isOffline ? 'Salva offline no celular (toque para liberar espaço)' : 'Baixar para o Cofre Offline'}
                >
                  {isOffline ? <CheckCircle2 size={16} /> : <Download size={16} />}
                </button>

                {isOnlinePc && (
                  <button
                    className="p3-ctrl-btn"
                    style={{ width: 28, height: 32, color: 'rgba(255,130,150,0.65)' }}
                    onClick={(e) => handleDeleteFromPc(e, track)}
                    title="Apagar da pasta do PC"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
