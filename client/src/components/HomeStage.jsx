import React, { useMemo } from 'react';
import { Play, Pause, Plus, Disc3, ArrowUpRight } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function CassetteCard({ title, countLabel, variant = 'custom', spinning = false, onClick }) {
  return (
    <button
      className={`dh-cassette variant-${variant} ${spinning ? 'is-spinning' : ''}`}
      onClick={onClick}
    >
      <span className="dh-cas-screw tl" />
      <span className="dh-cas-screw tr" />
      <span className="dh-cas-screw bl" />
      <span className="dh-cas-screw br" />

      <div className="dh-cas-label">
        <div className="dh-cas-head-row">
          <div className="dh-cas-title">{title}</div>
        </div>

        <div className="dh-cas-window">
          <span className="dh-cas-reel" />
          <span className="dh-cas-gauge" />
          <span className="dh-cas-reel" />
        </div>

        <div className="dh-cas-foot-row">
          <span>{countLabel}</span>
          <span className="dh-cas-state">{spinning ? '▶ PLAY' : 'P3-90'}</span>
        </div>
      </div>

      <div className="dh-cas-bridge">
        <i />
        <i />
        <i />
      </div>
    </button>
  );
}

export default function HomeStage({ onOpenPlayer, onOpenFolder, onOpenSearch, onCreatePlaylist }) {
  const {
    tracks,
    playlists,
    currentTrack,
    activeSourceKey,
    isPlaying,
    isOnlinePc,
    syncedIds,
    coverUrls,
    togglePlayPause,
  } = usePlayer();

  const now = new Date();
  const monthLabel = MONTHS_PT[now.getMonth()];
  const dayLabel = String(now.getDate()).padStart(2, '0');

  const getTrackCover = (t) => {
    if (!t) return null;
    return coverUrls[t.id] || (t.hasCover && isOnlinePc ? t.coverUrl : null);
  };

  const featuredTrack = currentTrack || tracks[0] || null;
  const featuredCover = getTrackCover(featuredTrack);
  const collectionCover = tracks.map(getTrackCover).find(Boolean) || null;

  const likedTracks = useMemo(() => tracks.filter((t) => t.liked), [tracks]);

  // ONLY the single cassette tape where the song was launched spins & lights up crimson!
  const isLikedSpinning = isPlaying && activeSourceKey === 'liked';
  const allSyncedOffline = tracks.length > 0 && tracks.every((t) => syncedIds.has(t.id));

  return (
    <div className="dh-scroll dh-home-stage">
      {/* Subtle Minimalist Persona 3 Backdrop */}
      <div className="dh-home-p3-bg" aria-hidden="true" />

      {/* GIANT SCULPTURAL PERSONA 3 CALENDAR HERO */}
      <div className="dh-hero-date-wrap">
        <h1 className="dh-hero-month">{monthLabel}</h1>
        <div className="dh-hero-day">{dayLabel}</div>
        <div className="dh-hero-sub">
          {tracks.length > 0 ? 'O que vamos ouvir agora?' : 'Pesquise abaixo para baixar sua primeira música'}
        </div>
      </div>

      {/* STRAIGHT SYMMETRICAL 2-SQUARE HERO: LEFT = NOW PLAYING · RIGHT = BESPOKE DISC VAULT */}
      <div className="dh-hero-squares">
        {/* LEFT SQUARE: Currently Playing / Last Paused Track */}
        <button
          className="dh-sq-now"
          onClick={() => {
            playP3Confirm();
            if (featuredTrack) onOpenPlayer();
            else onOpenSearch();
          }}
        >
          {featuredCover ? (
            <img src={featuredCover} alt={featuredTrack?.title || ''} className="dh-sq-now-img" />
          ) : (
            <img src="/assets/p3/fundo-clean.jpg" alt="musica." className="dh-sq-now-img" />
          )}

          <div className="dh-sq-now-veil">
            <div className="dh-sq-status-pill">
              {isPlaying ? (
                <>
                  <span className="dh-wave-bars">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>TOCANDO</span>
                </>
              ) : (
                <span>{featuredTrack ? 'PAUSADA' : 'musica.'}</span>
              )}
            </div>

            <div
              className="dh-card-now-orb"
              onClick={(e) => {
                if (!featuredTrack) return;
                e.stopPropagation();
                playP3Tick();
                togglePlayPause();
              }}
            >
              {isPlaying ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" style={{ marginLeft: 2 }} />
              )}
            </div>

            <div className="dh-card-now-meta">
              <div className="dh-card-now-title">{featuredTrack ? featuredTrack.title : 'Começar'}</div>
              <div className="dh-card-now-artist">
                {featuredTrack ? featuredTrack.artist : 'Toque para explorar'}
              </div>
            </div>
          </div>
        </button>

        {/* RIGHT SQUARE: Bespoke Creative "Suas Músicas" Persona Disc Vault */}
        <button
          className="dh-sq-vault"
          onClick={() => {
            playP3Confirm();
            onOpenFolder({ type: 'all', title: 'Suas Músicas' });
          }}
        >
          <div className="dh-sq-vault-grid" />

          <div className="dh-sq-vault-top">
            <div className="dh-vault-disc-cluster">
              <div className="dh-vault-vinyl">
                <div className="dh-vault-vinyl-core" />
              </div>
              <div className="dh-vault-sleeve">
                {collectionCover ? (
                  <img src={collectionCover} alt="" />
                ) : (
                  <Disc3 size={22} color="var(--p3-cyan)" />
                )}
              </div>
            </div>

            <span className="dh-vault-arrow">
              <ArrowUpRight size={15} />
            </span>
          </div>

          <div className="dh-sq-vault-bottom">
            <div className="dh-vault-big-num">{String(tracks.length).padStart(2, '0')}</div>
            <div className="dh-vault-label">Suas Músicas</div>
            <div className="dh-vault-sub">
              {tracks.length === 0
                ? 'Coleção completa'
                : allSyncedOffline
                ? 'Pronta offline'
                : isOnlinePc
                ? 'Salvando offline...'
                : 'Coleção completa'}
            </div>
          </div>
        </button>
      </div>

      {/* STRAIGHT PERSONA 3 CASSETTE TAPES GRID (Playlists & Collections) */}
      <div className="dh-section-label">FITAS &amp; PLAYLISTS</div>
      <div className="dh-cassette-grid">
        <CassetteCard
          title="Favoritas"
          countLabel={`${String(likedTracks.length).padStart(2, '0')} CURTIDAS`}
          variant="fav"
          spinning={isLikedSpinning}
          onClick={() => {
            playP3Confirm();
            onOpenFolder({ type: 'liked', title: 'Favoritas' });
          }}
        />

        {playlists.map((pl) => {
          const plTracks = pl.trackIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
          const spinning = isPlaying && activeSourceKey === `playlist:${pl.id}`;
          return (
            <CassetteCard
              key={pl.id}
              title={pl.name}
              countLabel={`${String(plTracks.length).padStart(2, '0')} ${plTracks.length === 1 ? 'MÚSICA' : 'MÚSICAS'}`}
              variant="custom"
              spinning={spinning}
              onClick={() => {
                playP3Confirm();
                onOpenFolder({ type: 'playlist', id: pl.id, title: pl.name });
              }}
            />
          );
        })}

        {/* "+ Nova Playlist" Ghost Cassette */}
        <button
          className="dh-cassette new-cassette"
          onClick={() => {
            playP3Tick();
            onCreatePlaylist();
          }}
        >
          <Plus size={22} color="var(--p3-cyan)" />
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 15, letterSpacing: '0.04em', color: '#e6f6ff' }}>
            NOVA PLAYLIST
          </div>
        </button>
      </div>

      {tracks.length === 0 && (
        <div style={{ textAlign: 'center', marginTop: 24, opacity: 0.65, fontSize: 13 }}>
          <Disc3 size={20} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          Toque na barra abaixo para pesquisar e baixar qualquer música.
        </div>
      )}
    </div>
  );
}
