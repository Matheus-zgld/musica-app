# musica.

Player pessoal de música com estética inspirada em **Persona 3 Reload**, servidor local no PC e **PWA Offline-First** para ouvir no celular — mesmo sem internet e com o PC desligado.

> **Privacidade e uso individual:** este repositório contém apenas o código-fonte base do aplicativo. Nenhuma música, playlist ou dado pessoal está incluído. Cada pessoa roda o servidor no próprio computador e gerencia sua própria pasta local de músicas.

---

## Principais Recursos

- **Visual Persona 3 Reload minimalista**:
  - Tela inicial com fitas cassete (a fita da playlist ativa gira os carretéis e muda para vermelho carmesim `#FF1E4D`).
  - Tela de playlist com disco de vinil giratório interativo, busca interna e paleta de cores dinâmica extraída da capa da música atual.
  - Player em tela cheia com carta de Tarot interativa (arrastável e clicável), equalizador LED reativo ao áudio e letras sincronizadas.
- **Busca e download direto do YouTube Music**:
  - Barra de pesquisa com filtros rápidos (**Coleção** | **Baixar**).
  - Pesquisa músicas via Deezer, YouTube Music (apenas faixas oficiais de estúdio, evitando introduções/avisos de videoclipes) e iTunes, com prévia de áudio de 30s.
  - Baixa automaticamente em MP3 320 kbps com capa em HD, tags ID3 e letras sincronizadas na pasta `./musicas` do seu computador.
- **Playlists, fila e aleatório inteligente**:
  - Criar, renomear, reordenar e excluir playlists e músicas da fila.
  - Loop de faixa, loop de playlist, aleatório comum e **Aleatório Inteligente** (baseado no histórico de reprodução e pulos).
- **Modo 100% Offline no Celular (PWA)**:
  - Sincroniza versões compactadas em Opus/AAC automaticamente para o navegador do celular (`IndexedDB` + `Service Worker`), permitindo ouvir fora de casa, no modo avião e com o PC desligado.

---

## Pré-requisitos

Antes de começar, instale no seu computador:

1. **[Node.js](https://nodejs.org/)** (versão 18 ou superior)
2. **[FFmpeg](https://ffmpeg.org/download.html)** disponível no `PATH` do sistema
   - No Windows, pode instalar rápido via PowerShell:
     ```powershell
     winget install Gyan.FFmpeg
     ```
3. **[yt-dlp](https://github.com/yt-dlp/yt-dlp/releases)** para baixar músicas pelo app:
   - Crie a pasta `bin/` na raiz do projeto e coloque o executável dentro dela:
     - **Windows**: `bin/yt-dlp.exe`
     - **Linux / macOS**: `bin/yt-dlp` (com permissão de execução `chmod +x bin/yt-dlp`)

---

## Como Configurar e Rodar (Passo a Passo)

### 1. Clone o repositório e instale as dependências

```bash
git clone https://github.com/Matheus-zgld/musica-app.git
cd musica-app
npm install
```

### 2. Gere o build do frontend

```bash
npm run build
```

### 3. Inicie o servidor local

```bash
npm start
```

O servidor será iniciado em **`http://localhost:3333`** e criará automaticamente:
- `./musicas/` — pasta monitorada automaticamente (você também pode jogar arquivos `.mp3`, `.flac`, `.m4a`, `.wav` ou `.ogg` diretamente nela).
- `./server/data/` — banco local (`db.json`), cache de capas e cache transcodificado para o celular.

> **Modo desenvolvimento (hot reload):** rode `npm run dev:server` em um terminal e `npm run dev:client` em outro.

---

## Como Usar no Celular (e Ouvir 100% Offline)

### Opção A — Na mesma rede Wi-Fi (mais simples)
1. No Windows, execute `Liberar-Firewall.bat` (como administrador) para liberar a porta `3333` na rede local.
2. Inicie o servidor (`npm start` ou `Iniciar-Musica.bat`) e veja no terminal o endereço **`Celular LAN`** (ex.: `http://192.168.x.x:3333`).
3. Abra esse endereço no navegador do celular (Chrome no Android ou Safari no iOS).

### Opção B — Link HTTPS fixo + Instalação como App Offline (Recomendado)
Para instalar como PWA com Service Worker e modo 100% offline no celular (funcionando até com o PC desligado depois de sincronizar), o navegador exige **HTTPS**. A forma mais simples e privada é usar o **[Tailscale](https://tailscale.com/)** (gratuito para uso pessoal):

1. Instale o **Tailscale** no PC e no celular com a mesma conta.
2. Com o servidor rodando na porta `3333`, execute no PC:
   ```bash
   tailscale serve --bg 3333
   ```
   *(No Windows, você também pode usar o atalho `Configurar-Link-Fixo-Tailscale.bat`.)*
3. O Tailscale exibirá seu endereço HTTPS privado e permanente (ex.: `https://seu-pc.ts.net/`).
4. Abra esse link no celular e toque em **Instalar aplicativo / Adicionar à tela inicial**.
5. Mantenha o app aberto alguns instantes com o PC ligado até o card **Suas Músicas** indicar **`Pronta offline`** — depois disso, todas as músicas sincronizadas tocam sem internet e com o PC desligado.

---

## Estrutura do Projeto

```text
musica-app/
├── client/                  # Frontend React 19 + Vite (PWA)
│   ├── public/              # Manifest, Service Worker, ícones, fontes e artes
│   └── src/
│       ├── components/      # Home (fitas), Playlist (vinil), Player (Tarot), Busca
│       ├── context/         # Estado global de áudio, fila e sincronização offline
│       ├── lib/             # IndexedDB offline vault, paleta dinâmica, busca fuzzy
│       └── styles/          # Design system Persona 3 Reload
├── server/                  # Backend Express + Node.js
│   ├── config.js            # Caminhos relativos e criação automática de pastas
│   ├── db.js                # Persistência local (JSON) de faixas e playlists
│   ├── downloader.js        # Download via yt-dlp + tags ID3v2.3 + capa em HD
│   ├── metadata.js          # Busca Deezer, YouTube Music (Songs), iTunes e LRCLIB
│   ├── scanner.js           # Monitoramento em tempo real da pasta musicas/
│   └── transcoder.js        # Transcodificação Opus/AAC leve para o modo offline
├── musicas/                 # (Criada localmente — ignorada no Git)
└── bin/                     # (Coloque seu yt-dlp aqui — ignorada no Git)
```

---

## Stack Utilizada

- **Frontend:** React 19, Vite, Lucide Icons, Web Audio API, Service Worker, IndexedDB
- **Backend:** Node.js, Express 5, Chokidar, `music-metadata`, FFmpeg, `yt-dlp`
- **APIs públicas de metadados/busca:** YouTube Music, Deezer, iTunes Search, LRCLIB
