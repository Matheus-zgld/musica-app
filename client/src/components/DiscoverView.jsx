import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Download,
  Play,
  Square,
  Link as LinkIcon,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  WifiOff,
  Music,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

function fmtDur(s) {
  if (!s) return '--:--';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export default function DiscoverView({ onNavigate }) {
  const { isOnlinePc, tracks, playTrack, syncTracksToPhone, refreshFromServer, showToast } = usePlayer();

  const [query, setQuery] = useState('');
  const [source, setSource] = useState('all'); // all | deezer | youtube
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [directUrl, setDirectUrl] = useState('');
  const [jobs, setJobs] = useState([]);
  const [previewId, setPreviewId] = useState(null);

  const previewAudioRef = useRef(null);
  const completedIdsRef = useRef(new Set());

  // Poll active download jobs while view is mounted
  useEffect(() => {
    if (!isOnlinePc) return;
    let alive = true;

    const poll = async () => {
      try {
        const res = await fetch('/api/downloads');
        if (!res.ok) return;
        const data = await res.json();
        if (!alive) return;
        const list = data.jobs || [];
        setJobs(list);

        // Detect freshly finished jobs -> refresh library & trigger Persona 3 Cut-In toast!
        for (const j of list) {
          if (j.status === 'done' && !completedIdsRef.current.has(j.id)) {
            completedIdsRef.current.add(j.id);
            await refreshFromServer({ silent: true });
            showToast('DOWNLOAD CONCLUÍDO!', `${j.title} salva em D:\\app-musica\\musicas`, { cutIn: true });
          }
        }
      } catch {
        // ignore poll error
      }
    };

    poll();
    const hasActive = jobs.some((j) => !['done', 'error'].includes(j.status));
    const timer = setInterval(poll, hasActive ? 1400 : 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [isOnlinePc, jobs.length, refreshFromServer, showToast]);

  // Stop 30s preview on unmount
  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, []);

  const handleSearch = async (e) => {
    e?.preventDefault();
    if (!query.trim() || !isOnlinePc) return;
    playP3Tick();
    setSearching(true);
    try {
      const res = await fetch(
        `/api/discover/search?q=${encodeURIComponent(query.trim())}&source=${encodeURIComponent(source)}`
      );
      const data = await res.json();
      setResults(data.results || []);
    } catch {
      showToast('ERRO NA BUSCA', 'Verifique a conexão do PC com a internet.');
    } finally {
      setSearching(false);
    }
  };

  const triggerDownload = async (item) => {
    if (!isOnlinePc) return;
    playP3Confirm();
    try {
      const res = await fetch('/api/discover/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      const data = await res.json();
      if (data.ok && data.job) {
        setJobs((prev) => [data.job, ...prev]);
        showToast('BAIXANDO NO PC...', `${item.title || item.url}`);
      }
    } catch (err) {
      showToast('ERRO AO INICIAR', err.message);
    }
  };

  const handleDirectDownload = async (e) => {
    e.preventDefault();
    if (!directUrl.trim()) return;
    await triggerDownload({ url: directUrl.trim(), title: 'Link Direto' });
    setDirectUrl('');
  };

  const togglePreview = (item) => {
    if (!item.previewUrl) return;
    const key = `${item.provider}-${item.providerId}`;
    if (previewId === key) {
      previewAudioRef.current?.pause();
      setPreviewId(null);
      return;
    }
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => setPreviewId(null);
    }
    previewAudioRef.current.src = item.previewUrl;
    previewAudioRef.current.play().catch(() => {});
    setPreviewId(key);
  };

  return (
    <div className="p3-view-scroll">
      <div className="p3-view-hero">
        <div className="p3-view-hero-bg" style={{ backgroundImage: "url('/assets/p3/title.jpg')" }} />
        <div className="p3-view-hero-content">
          <div className="p3-ribbon-quote">
            <span>DEEZER · ITUNES · YOUTUBE → PASTA DO PC</span>
          </div>
          <h1 className="p3-hero-title">BAIXAR MÚSICAS</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#d0f5ff' }}>
            Pesquisa e baixa MP3 320kbps com capa em HD, tags ID3 e letra sincronizada direto na pasta do PC!
          </p>
        </div>
      </div>

      {!isOnlinePc ? (
        <div className="p3-panel" style={{ textAlign: 'center', padding: '28px 16px' }}>
          <WifiOff size={36} color="var(--p3-crimson)" style={{ marginBottom: 8 }} />
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, marginBottom: 6 }}>
            PC OFFLINE NO MOMENTO
          </div>
          <p style={{ fontSize: 13, color: '#bfefff', margin: 0 }}>
            Para pesquisar na API e baixar músicas novas para a pasta do PC, conecte no Wi-Fi com o servidor rodando no PC.
            Suas músicas já sincronizadas continuam tocando normalmente na aba BIBLIOTECA e PLAYER!
          </p>
        </div>
      ) : (
        <>
          {/* SEARCH FORM */}
          <form onSubmit={handleSearch}>
            <div className="p3-search-box">
              <Search size={18} color="var(--p3-cyan)" />
              <input
                className="p3-search-input"
                placeholder="Ex: It's Going Down Now Persona 3, Daft Punk, Matuê..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="submit"
                className="p3-btn"
                style={{ padding: '6px 12px', fontSize: 12, marginRight: -4 }}
                disabled={searching}
              >
                <span>{searching ? '...' : 'BUSCAR'}</span>
              </button>
            </div>
          </form>

          {/* SOURCE FILTER TABS */}
          <div className="p3-pill-row">
            {[
              ['all', 'TUDO (API + YOUTUBE)'],
              ['deezer', 'DEEZER / ITUNES (HD TAGS)'],
              ['youtube', 'YOUTUBE (OSTs & REMIXES)'],
            ].map(([id, label]) => (
              <button
                key={id}
                className={`p3-pill ${source === id ? 'active' : ''}`}
                onClick={() => {
                  playP3Tick();
                  setSource(id);
                }}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* DIRECT LINK DOWNLOADER */}
          <form onSubmit={handleDirectDownload} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <div className="p3-search-box" style={{ flex: 1, marginBottom: 0 }}>
              <LinkIcon size={15} color="var(--p3-cyan)" />
              <input
                className="p3-search-input"
                style={{ padding: '8px 6px', fontSize: 12.5 }}
                placeholder="Ou cole um link direto do YouTube / SoundCloud..."
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
              />
            </div>
            <button type="submit" className="p3-btn secondary" disabled={!directUrl.trim()}>
              <Download size={14} />
              <span>LINK</span>
            </button>
          </form>

          {/* ACTIVE / RECENT DOWNLOAD JOBS */}
          {jobs.length > 0 && (
            <div className="p3-panel">
              <div className="p3-panel-title">FILA DE DOWNLOADS ({jobs.length})</div>
              {jobs.slice(0, 6).map((job) => {
                const doneTrack = job.trackId ? tracks.find((t) => t.id === job.trackId) : null;
                return (
                  <div
                    key={job.id}
                    style={{
                      padding: '8px 10px',
                      marginBottom: 6,
                      background: 'rgba(0, 12, 42, 0.78)',
                      borderLeft: `3.5px solid ${
                        job.status === 'done'
                          ? '#00e676'
                          : job.status === 'error'
                          ? 'var(--p3-crimson)'
                          : 'var(--p3-cyan)'
                      }`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {job.title} {job.artist ? `— ${job.artist}` : ''}
                        </div>
                        <div style={{ fontSize: 11, color: '#9ee8ff' }}>{job.message}</div>
                      </div>

                      {job.status === 'done' && doneTrack ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="p3-btn"
                            style={{ padding: '5px 10px', fontSize: 11 }}
                            onClick={() => {
                              playTrack(doneTrack, tracks);
                              onNavigate('player');
                            }}
                          >
                            <Play size={12} fill="currentColor" />
                            <span>OUVIR</span>
                          </button>
                          <button
                            className="p3-btn secondary"
                            style={{ padding: '5px 10px', fontSize: 11 }}
                            onClick={() => syncTracksToPhone([doneTrack])}
                            title="Sincronizar para o Cofre Offline do celular"
                          >
                            <Download size={12} />
                            <span>OFFLINE</span>
                          </button>
                        </div>
                      ) : job.status === 'error' ? (
                        <AlertTriangle size={18} color="var(--p3-crimson)" />
                      ) : job.status === 'done' ? (
                        <CheckCircle2 size={18} color="#00e676" />
                      ) : (
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--p3-cyan)' }}>
                          {job.progress}%
                        </span>
                      )}
                    </div>

                    {!['done', 'error'].includes(job.status) && (
                      <div
                        style={{
                          height: 4,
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
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* SEARCH RESULTS */}
          {searching ? (
            <div className="p3-panel" style={{ textAlign: 'center', padding: 30 }}>
              <Loader2 size={28} color="var(--p3-cyan)" style={{ animation: 'spin 1s linear infinite' }} />
              <div style={{ marginTop: 8, fontFamily: 'var(--font-cond)', fontSize: 15 }}>
                PESQUISANDO NAS APIS DE MÚSICA &amp; YOUTUBE...
              </div>
            </div>
          ) : results.length > 0 ? (
            <div>
              {results.map((item) => {
                const key = `${item.provider}-${item.providerId}`;
                const isPreviewing = previewId === key;
                return (
                  <div key={key} className="p3-track-row">
                    <div className="p3-track-cover">
                      {item.coverUrl ? (
                        <img src={item.coverUrl} alt={item.title} loading="lazy" />
                      ) : (
                        <Music size={20} color="var(--p3-cyan)" />
                      )}
                      <span className="p3-track-arcana-mini" style={{ fontSize: 8, fontFamily: 'var(--font-mono)' }}>
                        {item.provider === 'youtube' ? 'YT' : item.provider === 'itunes' ? 'iT' : 'DZ'}
                      </span>
                    </div>

                    <div className="p3-track-body">
                      <div className="p3-track-title">{item.title}</div>
                      <div className="p3-track-sub">
                        <span>{item.artist}</span>
                        {item.album && <span>· {item.album}</span>}
                        <span>· {fmtDur(item.duration)}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {item.previewUrl && (
                        <button
                          className={`p3-icon-btn ${isPreviewing ? 'active' : ''}`}
                          style={{ width: 34, height: 34 }}
                          onClick={() => togglePreview(item)}
                          title="Prévia 30s"
                        >
                          {isPreviewing ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                        </button>
                      )}
                      <button
                        className="p3-btn"
                        style={{ padding: '7px 11px', fontSize: 11.5 }}
                        onClick={() => triggerDownload(item)}
                      >
                        <Download size={13} />
                        <span>BAIXAR</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p3-panel" style={{ textAlign: 'center', padding: '24px 14px', opacity: 0.85 }}>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, color: 'var(--p3-cyan)', marginBottom: 6 }}>
                BUSQUE QUALQUER MÚSICA DO MUNDO
              </div>
              <p style={{ fontSize: 12.5, margin: 0, color: '#bfefff' }}>
                Experimente pesquisar &quot;Color Your Night Persona 3&quot;, &quot;It&apos;s Going Down Now&quot; ou seu artista favorito — ela vai direto pra pasta do PC com capa e metadados!
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
