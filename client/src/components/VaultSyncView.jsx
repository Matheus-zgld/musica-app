import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  HardDrive,
  RefreshCw,
  Trash2,
  FolderOpen,
  Download,
  Wand2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext.jsx';
import { formatBytes, supportsOpusWebm } from '../lib/offlineVault.js';
import { playP3Tick, playP3Confirm } from '../lib/p3Audio.js';

const QUALITY_OPTIONS = [
  {
    id: 'opus48',
    label: 'ULTRA-LEVE (48 kbps)',
    desc: '~1,1 MB por música · ~85% menor que MP3 320k',
  },
  {
    id: 'opus64',
    label: 'EQUILIBRADO ★ (64 kbps)',
    desc: '~1,5 MB por música · som cristalino, ~78% menor',
  },
  {
    id: 'opus96',
    label: 'ALTA FIDELIDADE (96 kbps)',
    desc: '~2,2 MB por música · qualidade transparente',
  },
  {
    id: 'original',
    label: 'ORIGINAL DO PC',
    desc: 'Sem compressão (ocupa o tamanho integral do arquivo)',
  },
];

export default function VaultSyncView() {
  const {
    tracks,
    serverInfo,
    isOnlinePc,
    syncedIds,
    storageStats,
    syncQuality,
    setSyncQuality,
    sfxEnabled,
    setSfxEnabled,
    syncState,
    syncTracksToPhone,
    wipeOfflineAudioCache,
    refreshFromServer,
    showToast,
  } = usePlayer();

  const [folderInput, setFolderInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [enrichingAll, setEnrichingAll] = useState(false);

  useEffect(() => {
    if (serverInfo?.settings?.downloadDir) {
      setFolderInput(serverInfo.settings.downloadDir);
    }
  }, [serverInfo?.settings?.downloadDir]);

  const unsyncedTracks = tracks.filter((t) => !syncedIds.has(t.id));
  const likedUnsynced = tracks.filter((t) => t.liked && !syncedIds.has(t.id));
  const pcTotalBytes = serverInfo?.totalPcBytes || tracks.reduce((s, t) => s + (t.fileSize || 0), 0);
  const opusSupported = supportsOpusWebm();

  const handleForceScan = async () => {
    if (!isOnlinePc || scanning) return;
    setScanning(true);
    try {
      const res = await fetch('/api/library/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const data = await res.json();
      await refreshFromServer({ silent: true });
      showToast('PASTA ESCANEADA!', `${data.totalTracks || 0} música(s) indexadas.`, { cutIn: true });
    } finally {
      setScanning(false);
    }
  };

  const handleEnrichAll = async () => {
    if (!isOnlinePc || enrichingAll) return;
    setEnrichingAll(true);
    try {
      const res = await fetch('/api/library/enrich-all', { method: 'POST' });
      const data = await res.json();
      showToast('ENRIQUECIMENTO INICIADO', `${data.queued || 0} música(s) na fila para capa/letra/gênero.`);
    } finally {
      setTimeout(() => setEnrichingAll(false), 1500);
    }
  };

  const handleSaveFolder = async (e) => {
    e.preventDefault();
    if (!isOnlinePc || !folderInput.trim()) return;
    playP3Confirm();
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        downloadDir: folderInput.trim(),
        musicDirs: [folderInput.trim()],
      }),
    });
    if (res.ok) {
      await refreshFromServer({ silent: true });
      showToast('PASTA ATUALIZADA!', folderInput.trim(), { cutIn: true });
    }
  };

  return (
    <div className="p3-view-scroll">
      <div className="p3-view-hero">
        <div className="p3-view-hero-bg" style={{ backgroundImage: "url('/assets/p3/menu.jpg')" }} />
        <div className="p3-view-hero-content">
          <div className="p3-ribbon-quote">
            <span>
              {isOnlinePc ? 'LINK ATIVO COM PC · PRONTO P/ SINCRONIZAR' : 'MODO AUTÔNOMO · SEM PC & SEM INTERNET'}
            </span>
          </div>
          <h1 className="p3-hero-title">COFRE OFFLINE &amp; PC</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#d0f5ff' }}>
            Compactação automática em {opusSupported ? 'Opus (.webm)' : 'AAC (.m4a)'} para levar centenas de músicas offline ocupando uma fração mínima do celular!
          </p>
        </div>
      </div>

      {/* STORAGE & OFFLINE STATUS PANEL */}
      <div className="p3-panel">
        <div className="p3-panel-title">
          <Smartphone size={20} />
          <span>COFRE DO CELULAR (100% OFFLINE)</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <div style={{ background: 'rgba(0, 12, 42, 0.85)', padding: 10, borderLeft: '3px solid var(--p3-cyan)' }}>
            <div style={{ fontSize: 10.5, color: '#9ee8ff', fontFamily: 'var(--font-mono)' }}>MÚSICAS OFFLINE</div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, lineHeight: 1.1 }}>
              {syncedIds.size} <span style={{ fontSize: 15, opacity: 0.6 }}>/ {tracks.length}</span>
            </div>
          </div>

          <div style={{ background: 'rgba(0, 12, 42, 0.85)', padding: 10, borderLeft: '3px solid #00e676' }}>
            <div style={{ fontSize: 10.5, color: '#9ee8ff', fontFamily: 'var(--font-mono)' }}>ESPAÇO NO CELULAR</div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 28, lineHeight: 1.1, color: '#80ffb7' }}>
              {formatBytes(storageStats.totalVaultBytes)}
            </div>
            <div style={{ fontSize: 10, opacity: 0.72, fontFamily: 'var(--font-mono)' }}>
              PC original: {formatBytes(pcTotalBytes)}
            </div>
          </div>
        </div>

        {/* LIVE SYNC PROGRESS */}
        {syncState.running && (
          <div
            style={{
              padding: 10,
              marginBottom: 12,
              background: 'rgba(0, 40, 130, 0.75)',
              border: '1.5px solid var(--p3-cyan)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
              <span>Sincronizando: {syncState.currentTitle}</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--p3-cyan)' }}>
                {syncState.done}/{syncState.total}
              </span>
            </div>
            <div style={{ height: 6, background: 'rgba(255,255,255,0.15)', marginTop: 6 }}>
              <div
                style={{
                  height: '100%',
                  width: `${syncState.total ? (syncState.done / syncState.total) * 100 : 0}%`,
                  background: 'var(--p3-cyan)',
                  transition: 'width 0.25s ease',
                }}
              />
            </div>
          </div>
        )}

        {/* 1-TAP SYNC BUTTONS */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <button
            className="p3-btn"
            disabled={!isOnlinePc || syncState.running || unsyncedTracks.length === 0}
            onClick={() => syncTracksToPhone(unsyncedTracks)}
          >
            <Download size={14} />
            <span>
              {unsyncedTracks.length > 0
                ? `SINCRONIZAR NOVAS (${unsyncedTracks.length})`
                : 'TODAS SINCRONIZADAS ✓'}
            </span>
          </button>

          {likedUnsynced.length > 0 && (
            <button
              className="p3-btn secondary"
              disabled={!isOnlinePc || syncState.running}
              onClick={() => syncTracksToPhone(likedUnsynced)}
            >
              <span>SÓ FAVORITAS ({likedUnsynced.length})</span>
            </button>
          )}

          <button
            className="p3-btn danger"
            disabled={storageStats.syncedTracksCount === 0}
            onClick={() => {
              if (window.confirm('Limpar todas as músicas salvas offline neste celular (mantém tudo no PC)?')) {
                wipeOfflineAudioCache();
              }
            }}
          >
            <Trash2 size={14} />
            <span>LIBERAR CACHE ({formatBytes(storageStats.audioBytes)})</span>
          </button>
        </div>

        {/* QUALITY / COMPRESSION PRESET */}
        <div style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', color: 'var(--p3-cyan)', marginBottom: 6 }}>
          QUALIDADE DA COMPRESSÃO OFFLINE ({opusSupported ? 'OPUS' : 'AAC iOS'}):
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {QUALITY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setSyncQuality(opt.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                textAlign: 'left',
                padding: '9px 11px',
                background: syncQuality === opt.id ? 'rgba(0, 229, 255, 0.2)' : 'rgba(0, 12, 42, 0.72)',
                border: `1.5px solid ${syncQuality === opt.id ? 'var(--p3-cyan)' : 'rgba(0,229,255,0.2)'}`,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{opt.label}</div>
                <div style={{ fontSize: 11, opacity: 0.78 }}>{opt.desc}</div>
              </div>
              {syncQuality === opt.id && <CheckCircle2 size={18} color="var(--p3-cyan)" />}
            </button>
          ))}
        </div>
      </div>

      {/* QR CODE & MOBILE CONNECTION GUIDE */}
      {isOnlinePc && serverInfo && (
        <div className="p3-panel">
          <div className="p3-panel-title">
            <Wifi size={20} />
            <span>CONECTAR SEU CELULAR (QR CODE)</span>
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            {serverInfo.qrDataUrl && (
              <div
                style={{
                  background: '#ffffff',
                  padding: 8,
                  border: '3px solid var(--p3-cyan)',
                  boxShadow: '4px 4px 0 var(--p3-ink)',
                }}
              >
                <img src={serverInfo.qrDataUrl} alt="QR Code LAN" style={{ width: 148, height: 148, display: 'block' }} />
              </div>
            )}
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 15, fontWeight: 700, color: 'var(--p3-cyan)', marginBottom: 6 }}>
                {serverInfo.lanUrl}
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.55, color: '#d7f7ff' }}>
                <li>Conecte o celular no mesmo Wi-Fi do PC e aponte a câmera pro QR Code.</li>
                <li>Toque em <strong>Sincronizar Novas</strong> acima para gravar as músicas compactadas no Cofre Offline.</li>
                <li>
                  No navegador do celular, toque em <strong>Adicionar à Tela Inicial</strong> para instalar como app tela cheia.
                </li>
                <li>
                  <strong>Dica para 100% offline sem PC (Chrome Android):</strong> abra <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code>, cole <code>{serverInfo.lanUrl}</code> e ative — assim o app abre até em Modo Avião com o PC desligado!
                </li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* PC FOLDER SETTINGS & MAINTENANCE */}
      <div className="p3-panel">
        <div className="p3-panel-title">
          <HardDrive size={20} />
          <span>PASTA DE MÚSICAS NO PC &amp; SISTEMA</span>
        </div>

        <form onSubmit={handleSaveFolder} style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <div className="p3-search-box" style={{ flex: 1, minWidth: 200, marginBottom: 0 }}>
            <FolderOpen size={16} color="var(--p3-cyan)" />
            <input
              className="p3-search-input"
              style={{ padding: '8px 6px', fontSize: 13 }}
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              placeholder="C:\Users\SeuUsuario\Musicas"
              disabled={!isOnlinePc}
            />
          </div>
          <button type="submit" className="p3-btn" disabled={!isOnlinePc}>
            <span>SALVAR PASTA</span>
          </button>
        </form>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="p3-btn secondary" disabled={!isOnlinePc || scanning} onClick={handleForceScan}>
            <RefreshCw size={14} style={{ animation: scanning ? 'spin 1s linear infinite' : 'none' }} />
            <span>{scanning ? 'ESCANEANDO...' : 'RE-ESCANEAR PASTA'}</span>
          </button>

          <button className="p3-btn secondary" disabled={!isOnlinePc || enrichingAll} onClick={handleEnrichAll}>
            <Wand2 size={14} />
            <span>ENRIQUECER CAPAS &amp; LETRAS</span>
          </button>

          <button
            className="p3-btn secondary"
            onClick={() => {
              playP3Tick();
              setSfxEnabled(!sfxEnabled);
            }}
          >
            {sfxEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>SONS DE MENU P3: {sfxEnabled ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid rgba(0,229,255,0.2)',
            fontSize: 11.5,
            color: '#9ee8ff',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {isOnlinePc ? <ShieldCheck size={15} color="#00e676" /> : <WifiOff size={15} color="var(--p3-crimson)" />}
          <span>
            {isOnlinePc
              ? 'Conectado ao servidor local do PC. Alterações de curtidas e playlists são sincronizadas automaticamente.'
              : 'Sem conexão com o PC. Você pode ouvir todas as músicas do Cofre Offline normalmente.'}
          </span>
        </div>
      </div>
    </div>
  );
}
