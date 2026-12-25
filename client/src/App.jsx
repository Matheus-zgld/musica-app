import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronLeft,
  Search,
  Sparkles,
  Play,
  Pause,
  X,
} from 'lucide-react';
import { PlayerProvider, usePlayer } from './context/PlayerContext.jsx';
import HomeStage from './components/HomeStage.jsx';
import TarotPlayerView from './components/TarotPlayerView.jsx';
import UnifiedSearchView from './components/UnifiedSearchView.jsx';
import FolderDetailView from './components/FolderDetailView.jsx';
import P3CommandMenu from './components/P3CommandMenu.jsx';
import { playP3Tick, playP3Confirm } from './lib/p3Audio.js';

const AMBIENT_SHARDS = [
  { left: '8%', top: '78%', size: 12, delay: '0s', dur: '11s' },
  { left: '24%', top: '86%', size: 15, delay: '2.5s', dur: '13s' },
  { left: '72%', top: '82%', size: 11, delay: '1.2s', dur: '10s' },
  { left: '88%', top: '74%', size: 14, delay: '4.1s', dur: '12s' },
  { left: '48%', top: '90%', size: 10, delay: '6s', dur: '14s' },
];

function DarkHourApp() {
  const {
    tracks,
    currentTrack,
    isPlaying,
    isOnlinePc,
    coverUrls,
    toast,
    showToast,
    togglePlayPause,
    startSmartShuffleOn,
    createNewPlaylist,
  } = usePlayer();

  // Navigation: 'home' | 'player' | 'search' | 'folder'
  const [view, setView] = useState('home');
  const [activeFolder, setActiveFolder] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [createPlOpen, setCreatePlOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [slashKey, setSlashKey] = useState(0);

  // Refs for Android hardware Back button / swipe gesture integration
  const navStateRef = useRef({ view: 'home', activeFolder: null, menuOpen: false, createPlOpen: false, isPlaying: false });
  navStateRef.current = { view, activeFolder, menuOpen, createPlOpen, isPlaying };
  const lastBackExitPromptRef = useRef(0);

  // Persona 3 diagonal slash transition between views!
  const applyViewTransition = useCallback((nextView, folderObj = null) => {
    setSlashKey((k) => k + 1);
    setTimeout(() => {
      if (folderObj !== undefined && folderObj !== null) setActiveFolder(folderObj);
      setView(nextView);
    }, 90);
  }, []);

  const navigateWithSlash = useCallback(
    (nextView, folderObj = null, { skipHistory = false } = {}) => {
      const cur = navStateRef.current;
      if (nextView === cur.view && !folderObj) return;
      if (!skipHistory) {
        try {
          window.history.pushState(
            { dhApp: true, view: nextView, folder: folderObj || (nextView === 'folder' ? cur.activeFolder : null) },
            ''
          );
        } catch {
          // ignore history errors
        }
      }
      applyViewTransition(nextView, folderObj);
    },
    [applyViewTransition]
  );

  // Sync Android Back button / edge swipe with in-app screens & protect active music from accidental app close!
  useEffect(() => {
    try {
      window.history.replaceState({ dhRoot: true, view: 'home', folder: null }, '');
      window.history.pushState({ dhGuard: true, view: 'home', folder: null }, '');
    } catch {
      // ignore
    }

    const onPopState = (e) => {
      const cur = navStateRef.current;
      const st = e.state || {};

      // 1. Close open modals/menus first without leaving current view or stopping music
      if (cur.createPlOpen) {
        setCreatePlOpen(false);
        try {
          window.history.pushState({ dhApp: true, view: cur.view, folder: cur.activeFolder }, '');
        } catch {}
        return;
      }
      if (cur.menuOpen) {
        setMenuOpen(false);
        try {
          window.history.pushState({ dhApp: true, view: cur.view, folder: cur.activeFolder }, '');
        } catch {}
        return;
      }

      // 2. Navigate back cleanly between in-app views (Player -> Playlist -> Home, Search -> Home)
      if (cur.view !== 'home') {
        const targetView = st.view && st.view !== cur.view ? st.view : 'home';
        const targetFolder = targetView === 'folder' ? st.folder || cur.activeFolder : null;
        if (targetView === 'home' && !st.dhGuard) {
          // Ensure a user-activated guard entry sits on top of root when returning to Home
          try {
            window.history.pushState({ dhGuard: true, view: 'home', folder: null }, '');
          } catch {}
        }
        applyViewTransition(targetView, targetFolder);
        return;
      }

      // 3. On Home screen: if music is actively playing, protect from accidental exit & guide to Home gesture
      if (cur.isPlaying && !st.dhGuard) {
        const now = Date.now();
        if (now - lastBackExitPromptRef.current > 2400) {
          lastBackExitPromptRef.current = now;
          try {
            window.history.pushState({ dhGuard: true, view: 'home', folder: null }, '');
          } catch {}
          showToast('MÚSICA TOCANDO', 'Use o gesto Home para minimizar sem parar');
          return;
        }
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyViewTransition, showToast]);

  // Arm a user-activated history guard whenever playback becomes active on Home (satisfies Chrome Back intervention)
  useEffect(() => {
    if (isPlaying && view === 'home' && !window.history.state?.dhGuard) {
      try {
        window.history.pushState({ dhGuard: true, view: 'home', folder: null }, '');
      } catch {
        // ignore
      }
    }
  }, [isPlaying, view]);

  const handleMenuSelect = (id) => {
    if (id === 'all') {
      navigateWithSlash('folder', { type: 'all', title: 'Suas Músicas' });
      return;
    }
    navigateWithSlash(id);
  };

  const currentCover = currentTrack
    ? coverUrls[currentTrack.id] || (currentTrack.hasCover && isOnlinePc ? currentTrack.coverUrl : null)
    : null;

  return (
    <div className="dh-app">
      <div className="dh-ambient-glow" />

      {/* Delicate Persona 3 floating crystal shards */}
      <div className="dh-ambient-shards">
        {AMBIENT_SHARDS.map((s, i) => (
          <span
            key={i}
            className="dh-shard"
            style={{
              left: s.left,
              top: s.top,
              width: s.size,
              height: s.size,
              animationDelay: s.delay,
              animationDuration: s.dur,
            }}
          />
        ))}
      </div>

      {/* PERSONA 3 DIAGONAL SLASH TRANSITION */}
      {slashKey > 0 && (
        <div key={slashKey} className="dh-slash-veil">
          <div className="dh-slash-beam-1" />
          <div className="dh-slash-beam-2" />
        </div>
      )}

      {/* ULTRA-MINIMALIST TOP BAR (floats transparently over fullscreen Player & dynamic Playlist backdrop!) */}
      <header className={`dh-topbar ${view === 'player' || view === 'folder' ? 'floating' : ''}`}>
        {view === 'home' ? (
          <div style={{ width: 42, height: 42 }} aria-hidden="true" />
        ) : (
          <button
            className="dh-circle-btn"
            onClick={() => {
              playP3Tick();
              if (window.history.state?.dhApp) {
                window.history.back();
              } else {
                navigateWithSlash('home', null, { skipHistory: true });
              }
            }}
            title="Voltar"
          >
            <ChevronLeft size={21} />
          </button>
        )}

        {/* Subtle active song pill when playing outside Tarot Player */}
        {view !== 'player' && currentTrack && (
          <button
            className="dh-top-now-pill"
            onClick={() => {
              playP3Confirm();
              navigateWithSlash('player');
            }}
          >
            {currentCover && <img src={currentCover} alt="" className="dh-top-now-thumb" />}
            <span className="dh-top-now-text">{currentTrack.title}</span>
            {isPlaying && (
              <span className="dh-wave-bars">
                <i />
                <i />
                <i />
              </span>
            )}
          </button>
        )}

        <button
          className="dh-circle-btn"
          onClick={() => {
            playP3Tick();
            setMenuOpen(true);
          }}
          title="Menu Persona 3"
        >
          <span className="dh-two-lines">
            <span />
            <span />
          </span>
        </button>
      </header>

      {/* MAIN VIEWPORT */}
      <main className="dh-main">
        {view === 'home' && (
          <HomeStage
            onOpenPlayer={() => navigateWithSlash('player')}
            onOpenFolder={(f) => navigateWithSlash('folder', f)}
            onOpenSearch={() => navigateWithSlash('search')}
            onCreatePlaylist={() => setCreatePlOpen(true)}
          />
        )}

        {view === 'player' && <TarotPlayerView onOpenSearch={() => navigateWithSlash('search')} />}

        {view === 'search' && <UnifiedSearchView onOpenPlayer={() => navigateWithSlash('player')} />}

        {view === 'folder' && (
          <FolderDetailView
            folder={activeFolder}
            onOpenPlayer={() => navigateWithSlash('player')}
            onBack={() => navigateWithSlash('home')}
            onOpenSearch={() => navigateWithSlash('search')}
          />
        )}
      </main>

      {/* FLOATING BOTTOM SEARCH CAPSULE + GLOWING ORB (on Home & Folder views!) */}
      {(view === 'home' || view === 'folder') && (
        <div className="dh-floating-dock">
          <button
            className="dh-search-pill"
            onClick={() => {
              playP3Tick();
              navigateWithSlash('search');
            }}
          >
            <Search size={18} color="var(--p3-cyan)" />
            <span>Pesquisar ou baixar música...</span>
          </button>

          <button
            className="dh-glow-orb"
            onClick={() => {
              if (currentTrack) {
                playP3Tick();
                togglePlayPause();
              } else if (tracks.length > 0) {
                startSmartShuffleOn(tracks);
                navigateWithSlash('player');
              } else {
                playP3Tick();
                navigateWithSlash('search');
              }
            }}
            title={currentTrack ? (isPlaying ? 'Pausar' : 'Tocar') : 'Aleatório Inteligente'}
          >
            {currentTrack ? (
              isPlaying ? (
                <Pause size={21} fill="currentColor" />
              ) : (
                <Play size={21} fill="currentColor" style={{ marginLeft: 2 }} />
              )
            ) : (
              <Sparkles size={21} />
            )}
          </button>
        </div>
      )}

      {/* PERSONA 3 RELOAD TILTED COMMAND MENU */}
      <P3CommandMenu
        open={menuOpen}
        activeId={view === 'folder' ? 'all' : view}
        onSelect={handleMenuSelect}
        onClose={() => setMenuOpen(false)}
      />

      {/* CLEAN "NOVA PLAYLIST" MODAL */}
      {createPlOpen && (
        <div className="dh-sheet-backdrop" onClick={() => setCreatePlOpen(false)}>
          <div className="dh-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="dh-sheet-head">
              <div className="dh-sheet-title">NOVA PLAYLIST</div>
              <button className="dh-circle-btn" style={{ width: 36, height: 36 }} onClick={() => setCreatePlOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newPlName.trim()) return;
                const pl = await createNewPlaylist({ name: newPlName.trim() });
                setNewPlName('');
                setCreatePlOpen(false);
                if (pl) navigateWithSlash('folder', { type: 'playlist', id: pl.id, title: pl.name });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="dh-live-input-wrap">
                <input
                  className="dh-live-input"
                  placeholder="Nome da playlist..."
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  autoFocus
                />
              </div>
              <button type="submit" className="dh-pill-btn" style={{ alignSelf: 'flex-end' }}>
                Criar Playlist
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PERSONA 3 CUT-IN TOAST */}
      {toast && (
        <div key={toast.id} className="dh-toast">
          {toast.cutIn && <div className="dh-toast-cutin-bg" />}
          <div className="dh-toast-body">
            {toast.cutIn && (
              <span style={{ fontFamily: 'var(--font-display)', fontSize: 24, color: 'var(--p3-cyan)' }}>!!</span>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 16, letterSpacing: '0.04em' }}>
                {toast.title}
              </div>
              {toast.subtitle && (
                <div style={{ fontSize: 12, color: 'rgba(205, 236, 255, 0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {toast.subtitle}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <DarkHourApp />
    </PlayerProvider>
  );
}
