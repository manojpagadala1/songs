/* OneSong — Ad-Free Online & Offline Full-Song Music Player
 * Zero login, zero sign-up, zero API keys, zero ads.
 * Online: Audius public API + Internet Archive fallback/search
 * Offline: IndexedDB full audio blob storage + local file/folder import + Service Worker PWA
 */
(() => {
  'use strict';

  const AUDIUS_APP = 'OneSong';
  const AUDIUS_DEFAULT_HOST = 'https://api.audius.co';
  const FALLBACK_ART = './icon.svg';
  const AUTO_CACHE_LIMIT_BYTES = 450 * 1024 * 1024; // 450 MB soft cap for auto-saved songs
  const HIDDEN_TRACK_IDS = new Set(['audius_ZOWv4G4']);
  const HIDDEN_TITLE_RE = /\btrap\s+jumpin\b/i;
  const isHiddenTrack = (t) => !!t && (HIDDEN_TRACK_IDS.has(t.id) || HIDDEN_TITLE_RE.test(t.title || ''));
  const LANGUAGES = ['All', 'Telugu', 'Tamil', 'Hindi', 'English'];
  const LANGUAGE_QUERIES = {
    Telugu: [
      'telugu song',
      'telugu',
      'tollywood',
      'telugu melody',
      'telugu love',
      'telugu mass',
      'telugu remix',
      'telugu dj',
      'telugu bgm',
      'pushpa telugu',
      'rrr telugu',
      'bahubali telugu',
      'arjun reddy telugu',
      'devara telugu',
      'salaar telugu',
      'kalki telugu',
      'guntur kaaram',
      'sita ramam',
      'rangasthalam',
      'ala vaikunthapurramuloo',
      'sid sriram telugu',
      'thaman telugu',
      'dsp telugu',
      'anirudh telugu',
      'spb telugu',
      'telugu old songs',
      'telugu devotional',
      'telugu folk',
      'telugu hits',
      'hi nanna telugu',
    ],
    Tamil: ['tamil song', 'tamil hits', 'kollywood', 'tamil melody', 'tamil love', 'anirudh tamil', 'ar rahman tamil'],
    Hindi: ['hindi song', 'bollywood', 'hindi lofi', 'hindi remix', 'arijit singh', 'bollywood hits'],
    English: ['english pop', 'english song', 'english hits', 'english trending'],
  };
  const GENRES = [
    'All',
    'Electronic',
    'Hip-Hop/Rap',
    'Pop',
    'Lo-Fi',
    'R&B/Soul',
    'Rock',
    'Ambient',
    'House',
    'Jazz',
    'Classical',
    'Soundtrack',
  ];

  const ICONS = {
    play: '<path d="M8 5.14v13.72a1 1 0 0 0 1.53.85l10.67-6.86a1 1 0 0 0 0-1.7L9.53 4.29A1 1 0 0 0 8 5.14z" fill="currentColor"/>',
    pause: '<rect x="6" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/><rect x="13.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor"/>',
    heart: '<path d="M12 20s-7.5-4.6-9.4-9.2C1.2 7.4 3.4 4 7 4c2.1 0 3.7 1.1 5 2.7C13.3 5.1 14.9 4 17 4c3.6 0 5.8 3.4 4.4 6.8C19.5 15.4 12 20 12 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    check: '<path d="M5 13l4 4L19 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    volHigh: '<path d="M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    volMute: '<path d="M11 5 6 9H3v6h3l5 4V5zM22 9l-6 6M16 9l6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  };

  // App state
  const state = {
    audiusHost: AUDIUS_DEFAULT_HOST,
    view: 'discover', // discover | search | offline | favorites | playlist:<id>
    language: 'Telugu',
    genre: 'All',
    trendingTime: 'week', // week | month | year | allTime
    searchQuery: '',
    source: 'all', // all | audius | archive
    discoverTracks: [],
    searchTracks: [],
    offlineTracks: [], // metadata list from IndexedDB
    offlineIds: new Set(),
    savingIds: new Set(),
    favorites: new Map(), // id -> track metadata
    playlists: [],
    queue: [],
    queueIndex: -1,
    currentTrack: null,
    isPlaying: false,
    shuffle: false,
    repeat: 'all', // off | all | one
    autoCache: false,
    volume: 0.85,
    muted: false,
    activeAudioUrl: null,
    activeArtUrl: null,
    artworkCache: new Map(), // id -> objectURL for offline art blobs
    deferredInstallPrompt: null,
    isLoadingView: false,
    autoplayBlocked: false,
    triedInitialAutoplay: true,
    lyricsTrackId: null,
    lyricsLines: [], // [{ time: number|null, text: string }]
    lyricsSynced: false,
    activeLyricIndex: -1,
    lyricsRawText: '',
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const el = {
    audio: $('audioPlayer'),
    sidebar: $('sidebar'),
    mobileMenuBtn: $('mobileMenuBtn'),
    searchForm: $('searchForm'),
    searchInput: $('searchInput'),
    sourceSelect: $('sourceSelect'),
    networkStatus: $('networkStatus'),
    networkStatusText: $('networkStatusText'),
    importFilesBtn: $('importFilesBtn'),
    importFolderBtn: $('importFolderBtn'),
    fileInput: $('fileInput'),
    folderInput: $('folderInput'),
    installPwaBtn: $('installPwaBtn'),
    autoCacheToggle: $('autoCacheToggle'),
    clearCacheBtn: $('clearCacheBtn'),
    storageUsedLabel: $('storageUsedLabel'),
    storageBarFill: $('storageBarFill'),
    offlineCountBadge: $('offlineCountBadge'),
    favCountBadge: $('favCountBadge'),
    playlistNavList: $('playlistNavList'),
    createPlaylistBtn: $('createPlaylistBtn'),
    autoplayBanner: $('autoplayBanner'),
    autoplayBannerLabel: $('autoplayBannerLabel'),
    autoplayStartBtn: $('autoplayStartBtn'),
    heroArtwork: $('heroArtwork'),
    heroEq: $('heroEq'),
    heroEyebrow: $('heroEyebrow'),
    heroTitle: $('heroTitle'),
    heroSubtitle: $('heroSubtitle'),
    heroPlayBtn: $('heroPlayBtn'),
    heroPlayIcon: $('heroPlayIcon'),
    heroPlayText: $('heroPlayText'),
    heroSaveBtn: $('heroSaveBtn'),
    heroSaveText: $('heroSaveText'),
    heroLyricsBtn: $('heroLyricsBtn'),
    heroShuffleAllBtn: $('heroShuffleAllBtn'),
    visualizerCanvas: $('visualizerCanvas'),
    languageChips: $('languageChips'),
    genreChips: $('genreChips'),
    viewTitle: $('viewTitle'),
    viewSubtitle: $('viewSubtitle'),
    viewHeaderActions: $('viewHeaderActions'),
    tracksContainer: $('tracksContainer'),
    lyricsDrawer: $('lyricsDrawer'),
    lyricsToggleBtn: $('lyricsToggleBtn'),
    closeLyricsBtn: $('closeLyricsBtn'),
    editLyricsBtn: $('editLyricsBtn'),
    lyricsModeBadge: $('lyricsModeBadge'),
    lyricsSearchForm: $('lyricsSearchForm'),
    lyricsSearchInput: $('lyricsSearchInput'),
    lyricsNowMeta: $('lyricsNowMeta'),
    lyricsBody: $('lyricsBody'),
    queueDrawer: $('queueDrawer'),
    queueToggleBtn: $('queueToggleBtn'),
    closeQueueBtn: $('closeQueueBtn'),
    clearQueueBtn: $('clearQueueBtn'),
    queueList: $('queueList'),
    playerArt: $('playerArt'),
    playerTitle: $('playerTitle'),
    playerArtist: $('playerArtist'),
    playerFavBtn: $('playerFavBtn'),
    playerOfflineBtn: $('playerOfflineBtn'),
    shuffleBtn: $('shuffleBtn'),
    prevBtn: $('prevBtn'),
    playPauseBtn: $('playPauseBtn'),
    playPauseIcon: $('playPauseIcon'),
    stopBtn: $('stopBtn'),
    nextBtn: $('nextBtn'),
    repeatBtn: $('repeatBtn'),
    currentTime: $('currentTime'),
    totalTime: $('totalTime'),
    seekBar: $('seekBar'),
    exportTrackBtn: $('exportTrackBtn'),
    muteBtn: $('muteBtn'),
    volumeIcon: $('volumeIcon'),
    volumeBar: $('volumeBar'),
    dropOverlay: $('dropOverlay'),
    modalBackdrop: $('modalBackdrop'),
    modalTitle: $('modalTitle'),
    modalBody: $('modalBody'),
    modalCloseBtn: $('modalCloseBtn'),
    toastContainer: $('toastContainer'),
  };

  let isSeeking = false;
  let audioCtx = null;
  let analyser = null;
  let sourceNode = null;
  let freqData = null;
  let vizAnimId = null;

  /* ---------------- Utilities ---------------- */
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function fmtBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function escHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);
  }

  function toast(msg, kind = '') {
    const div = document.createElement('div');
    div.className = `toast ${kind}`;
    div.textContent = msg;
    el.toastContainer.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s';
      setTimeout(() => div.remove(), 260);
    }, 2800);
  }

  function updateNetworkUI() {
    const online = navigator.onLine;
    el.networkStatus.classList.toggle('offline', !online);
    el.networkStatusText.textContent = online ? 'Online' : 'Offline';
  }

  function getTrackArt(track) {
    if (!track) return FALLBACK_ART;
    if (state.artworkCache.has(track.id)) return state.artworkCache.get(track.id);
    return track.artworkUrl || FALLBACK_ART;
  }

  function stripTrackForStorage(track) {
    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      genre: track.genre || 'Music',
      duration: track.duration || 0,
      source: track.source || 'audius',
      artworkUrl: track.artworkUrl || '',
      streamUrl: track.streamUrl || '',
      isLocal: !!track.isLocal,
    };
  }

  /* ---------------- Online Music APIs ---------------- */
  async function resolveAudiusHost() {
    try {
      const res = await fetch('https://api.audius.co', { cache: 'no-store' });
      if (!res.ok) return state.audiusHost;
      const json = await res.json();
      if (Array.isArray(json.data) && json.data.length > 0) {
        state.audiusHost = json.data[0].replace(/\/$/, '');
      }
    } catch {
      // Keep default host
    }
    return state.audiusHost;
  }

  function normalizeAudiusTrack(item) {
    const art = item.artwork || {};
    const artworkUrl = art['480x480'] || art['150x150'] || art['1000x1000'] || '';
    const releaseDate = item.release_date || item.created_at || '';
    const releaseTs = releaseDate ? Date.parse(releaseDate) : 0;
    const isNew = Number.isFinite(releaseTs) && releaseTs > 0 && (Date.now() - releaseTs) <= 14 * 24 * 60 * 60 * 1000;
    return {
      id: `audius_${item.id}`,
      rawId: item.id,
      title: item.title || 'Untitled Track',
      artist: (item.user && (item.user.name || item.user.handle)) || 'Unknown Artist',
      genre: item.genre || 'Music',
      duration: Number(item.duration) || 0,
      releaseTs: Number.isFinite(releaseTs) ? releaseTs : 0,
      isNew,
      source: 'audius',
      artworkUrl,
      streamUrl: `${state.audiusHost}/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=${AUDIUS_APP}`,
      isLocal: false,
    };
  }

  async function fetchAudiusTrending(genre = 'All', timeWindow = state.trendingTime) {
    const params = new URLSearchParams({ app_name: AUDIUS_APP, time: timeWindow || 'week', limit: '100' });
    if (genre && genre !== 'All') params.set('genre', genre);
    const url = `${state.audiusHost}/v1/tracks/trending?${params.toString()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
    const json = await res.json();
    return (json.data || [])
      .filter((t) => t && t.id && t.is_streamable !== false && (t.duration || 0) >= 90)
      .map(normalizeAudiusTrack)
      .filter((t) => !isHiddenTrack(t));
  }

  async function fetchAudiusSearch(query) {
    const params = new URLSearchParams({ query, app_name: AUDIUS_APP, limit: '50' });
    const url = `${state.audiusHost}/v1/tracks/search?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
    const json = await res.json();
    return (json.data || [])
      .filter((t) => t && t.id && t.is_streamable !== false && (t.duration || 0) >= 90)
      .map(normalizeAudiusTrack)
      .filter((t) => !isHiddenTrack(t));
  }

  async function fetchArchiveSearch(query, rows = 50, page = 1) {
    const q = query
      ? `mediatype:audio AND (format:"VBR MP3" OR format:"MP3") AND (${query})`
      : `mediatype:audio AND (format:"VBR MP3" OR format:"MP3") AND (collection:etree OR collection:audio_music)`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=subject&rows=${rows}&page=${page}&output=json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Archive HTTP ${res.status}`);
    const json = await res.json();
    const docs = (json.response && json.response.docs) || [];
    return docs.map((d) => ({
      id: `archive_${d.identifier}`,
      rawId: d.identifier,
      title: d.title || d.identifier,
      artist: Array.isArray(d.creator) ? d.creator[0] : (d.creator || 'Internet Archive'),
      genre: Array.isArray(d.subject) ? d.subject[0] : (d.subject || 'Archive'),
      duration: 0,
      source: 'archive',
      artworkUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      streamUrl: '', // resolved lazily from metadata
      isLocal: false,
    }));
  }

  async function resolveArchiveStreamUrl(track) {
    if (track.streamUrl) return track.streamUrl;
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(track.rawId)}`);
    if (!res.ok) throw new Error('Archive metadata unavailable');
    const json = await res.json();
    const files = json.files || [];
    const mp3 = files.find((f) => /\.mp3$/i.test(f.name) && f.format && /MP3/i.test(f.format))
      || files.find((f) => /\.(mp3|ogg|m4a|flac)$/i.test(f.name));
    if (!mp3) throw new Error('No playable audio file found');
    const url = `https://archive.org/download/${encodeURIComponent(track.rawId)}/${encodeURIComponent(mp3.name).replace(/%2F/g, '/')}`;
    track.streamUrl = url;
    if (!track.duration && mp3.length) {
      const n = Number(mp3.length);
      if (Number.isFinite(n)) track.duration = n;
    }
    return url;
  }

  /* ---------------- Offline & Local Library ---------------- */
  async function refreshOfflineLibrary() {
    const list = await OneSongDB.getAllOfflineTracksMeta();
    state.offlineTracks = list;
    state.offlineIds = new Set(list.map((t) => t.id));
    el.offlineCountBadge.textContent = String(list.length);

    const stats = await OneSongDB.getStorageStats();
    el.storageUsedLabel.textContent = fmtBytes(stats.bytes);
    const pct = Math.min(100, (stats.bytes / AUTO_CACHE_LIMIT_BYTES) * 100);
    el.storageBarFill.style.width = `${pct.toFixed(1)}%`;

    // Preload offline artwork blobs for tracks shown
    for (const t of list.slice(0, 60)) {
      if (t.hasArtworkBlob && !state.artworkCache.has(t.id)) {
        OneSongDB.getOfflineTrack(t.id).then((rec) => {
          if (rec && rec.artworkBlob) {
            state.artworkCache.set(t.id, URL.createObjectURL(rec.artworkBlob));
          }
        }).catch(() => {});
      }
    }
  }

  async function saveTrackOffline(track, { silent = false } = {}) {
    if (!track || track.isLocal || state.offlineIds.has(track.id) || state.savingIds.has(track.id)) {
      return;
    }
    state.savingIds.add(track.id);
    updatePlayerButtons();
    renderTracks();

    try {
      let url = track.streamUrl;
      if (track.source === 'archive' && !url) {
        url = await resolveArchiveStreamUrl(track);
      }
      if (!url) throw new Error('No stream URL available');

      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const audioBlob = await res.blob();
      if (!audioBlob || audioBlob.size < 10000) throw new Error('Audio download incomplete');

      let artworkBlob = null;
      if (track.artworkUrl) {
        try {
          const artRes = await fetch(track.artworkUrl);
          if (artRes.ok) artworkBlob = await artRes.blob();
        } catch {
          // Artwork optional for offline cache
        }
      }

      await OneSongDB.saveOfflineTrack({
        ...stripTrackForStorage(track),
        streamUrl: url,
        audioBlob,
        artworkBlob,
        isLocal: false,
      });

      if (artworkBlob) {
        state.artworkCache.set(track.id, URL.createObjectURL(artworkBlob));
      }

      await refreshOfflineLibrary();
      if (!silent) toast(`Saved offline: ${track.title}`, 'success');
    } catch (err) {
      if (!silent) toast(`Could not save offline: ${err.message}`, 'error');
    } finally {
      state.savingIds.delete(track.id);
      updatePlayerButtons();
      renderTracks();
    }
  }

  async function maybeAutoCache(track) {
    if (!state.autoCache || !navigator.onLine) return;
    if (!track || track.isLocal || state.offlineIds.has(track.id) || state.savingIds.has(track.id)) return;
    // Skip auto-saving very long DJ mixes (>15 min); user can still save them manually.
    if (track.duration && track.duration > 900) return;
    const stats = await OneSongDB.getStorageStats();
    if (stats.bytes >= AUTO_CACHE_LIMIT_BYTES) return;
    saveTrackOffline(track, { silent: true });
  }

  async function removeOfflineTrack(id) {
    await OneSongDB.deleteOfflineTrack(id);
    if (state.artworkCache.has(id)) {
      URL.revokeObjectURL(state.artworkCache.get(id));
      state.artworkCache.delete(id);
    }
    await refreshOfflineLibrary();
    toast('Removed from offline storage');
    renderTracks();
    updatePlayerButtons();
  }

  function readAudioDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const a = new Audio();
      a.preload = 'metadata';
      const done = (val) => {
        URL.revokeObjectURL(url);
        resolve(val);
      };
      a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => done(0);
      a.src = url;
    });
  }

  async function importLocalFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) =>
      f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(f.name)
    );
    if (!files.length) {
      toast('No audio files found', 'error');
      return;
    }

    toast(`Importing ${files.length} audio file${files.length > 1 ? 's' : ''}...`);
    let imported = 0;
    let firstTrack = null;

    for (const file of files) {
      const baseName = file.name.replace(/\.[^/.]+$/, '');
      const parts = baseName.split(/\s*[-–—]\s*/);
      const artist = parts.length >= 2 ? parts[0].trim() : 'Local Library';
      const title = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : baseName;
      const id = `local_${file.name}_${file.size}_${file.lastModified}`;
      const duration = await readAudioDuration(file);

      const rec = await OneSongDB.saveOfflineTrack({
        id,
        title,
        artist,
        genre: 'Local File',
        duration,
        source: 'local',
        artworkUrl: '',
        artworkBlob: null,
        streamUrl: '',
        audioBlob: file,
        isLocal: true,
      });
      if (!firstTrack) firstTrack = rec;
      imported++;
    }

    await refreshOfflineLibrary();
    toast(`Added ${imported} song${imported > 1 ? 's' : ''} to Offline Library`, 'success');
    setView('offline');

    if (!state.currentTrack) {
      el.audio.pause();
      el.audio.currentTime = 0;
      state.isPlaying = false;
      updatePlayerUI();
    }
  }

  function stopPlayback() {
    el.audio.pause();
    el.audio.currentTime = 0;
    state.isPlaying = false;
    el.currentTime.textContent = '0:00';
    el.seekBar.value = '0';
    updatePlayerUI();
    renderTracks();
  }

  /* ---------------- Audio Playback Engine ---------------- */
  function revokeActiveAudioUrl() {
    if (state.activeAudioUrl && state.activeAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(state.activeAudioUrl);
    }
    state.activeAudioUrl = null;
  }

  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      audioCtx = new AudioCtx();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      freqData = new Uint8Array(analyser.frequencyBinCount);
      sourceNode = audioCtx.createMediaElementSource(el.audio);
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function startVisualizer() {
    if (vizAnimId) return;
    const canvas = el.visualizerCanvas;
    const ctx = canvas.getContext('2d');
    const barCount = 36;
    const smoothBars = new Float32Array(barCount);

    const draw = (time) => {
      vizAnimId = requestAnimationFrame(draw);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let hasRealData = false;
      if (analyser && state.isPlaying && freqData && el.audio.src.startsWith('blob:')) {
        analyser.getByteFrequencyData(freqData);
        hasRealData = freqData.some((v) => v > 2);
      }

      const gap = 3;
      const barW = (w - gap * (barCount - 1)) / barCount;
      for (let i = 0; i < barCount; i++) {
        let target = 0.08;
        if (state.isPlaying) {
          if (hasRealData) {
            target = (freqData[i % freqData.length] || 0) / 255;
          } else {
            const t = time * 0.0045;
            target = 0.25 + 0.35 * Math.sin(t + i * 0.45) * Math.cos(t * 0.5 + i * 0.2) + 0.18 * Math.sin(t * 1.9 + i);
            target = Math.max(0.12, Math.min(0.95, target));
          }
        }
        smoothBars[i] += (target - smoothBars[i]) * 0.18;
        const barH = Math.max(4, smoothBars[i] * (h - 14));
        const x = i * (barW + gap);
        const y = h - barH;
        const grad = ctx.createLinearGradient(0, y, 0, h);
        grad.addColorStop(0, '#34d399');
        grad.addColorStop(0.6, '#10b981');
        grad.addColorStop(1, '#0ea5e9');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, barW, barH, 3) : ctx.rect(x, y, barW, barH);
        ctx.fill();
      }
    };
    draw(0);
  }

  async function loadAndPlayCurrent(autoplay = true) {
    const track = state.currentTrack;
    if (!track) return;

    updatePlayerUI();
    renderTracks();
    renderQueue();

    revokeActiveAudioUrl();

    try {
      // 1. Prefer offline IndexedDB copy when available (instant & zero data usage!)
      const offlineRec = await OneSongDB.getOfflineTrack(track.id);
      if (offlineRec && offlineRec.audioBlob) {
        const blobUrl = URL.createObjectURL(offlineRec.audioBlob);
        state.activeAudioUrl = blobUrl;
        el.audio.removeAttribute('crossorigin');
        el.audio.src = blobUrl;
        if (offlineRec.artworkBlob && !state.artworkCache.has(track.id)) {
          state.artworkCache.set(track.id, URL.createObjectURL(offlineRec.artworkBlob));
          updatePlayerUI();
        }
      } else {
        if (!navigator.onLine) {
          toast('You are offline — play a song from Offline Library', 'error');
          return;
        }
        let streamUrl = track.streamUrl;
        if (track.source === 'archive') {
          streamUrl = await resolveArchiveStreamUrl(track);
        }
        if (!streamUrl) throw new Error('Stream unavailable');
        state.activeAudioUrl = streamUrl;
        el.audio.removeAttribute('crossorigin');
        el.audio.src = streamUrl;
      }

      el.audio.volume = state.muted ? 0 : state.volume;
      el.audio.load();

      if (autoplay) {
        try {
          await el.audio.play();
          state.isPlaying = true;
          state.autoplayBlocked = false;
          el.autoplayBanner.classList.add('hidden');
          // Auto-cache after a brief moment so playback starts instantaneously
          setTimeout(() => {
            if (state.currentTrack && state.currentTrack.id === track.id) {
              maybeAutoCache(track);
            }
          }, 2500);
        } catch (playErr) {
          state.isPlaying = false;
          if (playErr && playErr.name === 'NotAllowedError') {
            state.autoplayBlocked = true;
            el.autoplayBannerLabel.textContent = `"${track.title}" is loaded and ready — click Play Now or press Space to start!`;
            el.autoplayBanner.classList.remove('hidden');
          } else {
            toast(`Playback error: ${playErr.message || 'Try next song'}`, 'error');
          }
        }
      } else {
        state.isPlaying = false;
      }

      updateMediaSession(track);
      updatePlayerUI();
      saveSessionState();
      if (!el.lyricsDrawer.classList.contains('closed')) {
        loadLyricsForTrack(track);
      } else {
        state.lyricsTrackId = null;
      }
    } catch (err) {
      state.isPlaying = false;
      updatePlayerUI();
      toast(`Could not load "${track.title}": ${err.message}`, 'error');
    }
  }

  async function playTrack(track, listContext = null, autoplay = true) {
    if (!track) return;
    if (Array.isArray(listContext) && listContext.length) {
      state.queue = listContext.slice();
      const idx = state.queue.findIndex((t) => t.id === track.id);
      state.queueIndex = idx >= 0 ? idx : 0;
    } else if (state.queue.length === 0) {
      state.queue = [track];
      state.queueIndex = 0;
    } else {
      const idx = state.queue.findIndex((t) => t.id === track.id);
      if (idx >= 0) {
        state.queueIndex = idx;
      } else {
        state.queue.splice(state.queueIndex + 1, 0, track);
        state.queueIndex++;
      }
    }
    state.currentTrack = track;
    await loadAndPlayCurrent(autoplay);
  }

  async function togglePlayPause() {
    if (!state.currentTrack) {
      const list = getVisibleTracks();
      if (list.length) await playTrack(list[0], list, true);
      else toast('No tracks loaded yet');
      return;
    }
    if (el.audio.paused) {
      try {
        await el.audio.play();
        state.isPlaying = true;
        state.autoplayBlocked = false;
        el.autoplayBanner.classList.add('hidden');
      } catch (err) {
        toast(`Playback blocked: ${err.message}`, 'error');
      }
    } else {
      el.audio.pause();
      state.isPlaying = false;
    }
    updatePlayerUI();
  }

  function playNext() {
    if (!state.queue.length) return;
    if (state.repeat === 'one' && state.currentTrack) {
      el.audio.currentTime = 0;
      el.audio.play().catch(() => {});
      return;
    }
    if (state.shuffle && state.queue.length > 1) {
      let nextIdx = state.queueIndex;
      while (nextIdx === state.queueIndex) {
        nextIdx = Math.floor(Math.random() * state.queue.length);
      }
      state.queueIndex = nextIdx;
    } else {
      if (state.queueIndex + 1 < state.queue.length) {
        state.queueIndex++;
      } else if (state.repeat === 'all') {
        state.queueIndex = 0;
      } else {
        state.isPlaying = false;
        updatePlayerUI();
        return;
      }
    }
    state.currentTrack = state.queue[state.queueIndex];
    loadAndPlayCurrent(true);
  }

  function playPrev() {
    if (!state.queue.length) return;
    if (el.audio.currentTime > 4) {
      el.audio.currentTime = 0;
      return;
    }
    state.queueIndex = (state.queueIndex - 1 + state.queue.length) % state.queue.length;
    state.currentTrack = state.queue[state.queueIndex];
    loadAndPlayCurrent(true);
  }

  function updateMediaSession(track) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: 'OneSong',
        artwork: track.artworkUrl ? [{ src: track.artworkUrl, sizes: '480x480', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
    } catch {
      // Ignore unsupported media session actions
    }
  }

  async function exportCurrentTrack() {
    const track = state.currentTrack;
    if (!track) {
      toast('Play or select a song first');
      return;
    }
    try {
      const offlineRec = await OneSongDB.getOfflineTrack(track.id);
      let blob = offlineRec ? offlineRec.audioBlob : null;
      if (!blob) {
        if (!navigator.onLine) {
          toast('Offline: song not saved locally', 'error');
          return;
        }
        toast(`Downloading "${track.title}"...`);
        const url = track.source === 'archive' ? await resolveArchiveStreamUrl(track) : track.streamUrl;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        blob = await res.blob();
      }
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      const safeName = `${track.artist} - ${track.title}`.replace(/[<>:"/\\|?*]+/g, '_').slice(0, 120);
      a.download = `${safeName}.mp3`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      toast(`Downloaded "${track.title}"`, 'success');
    } catch (err) {
      toast(`Download failed: ${err.message}`, 'error');
    }
  }

  /* ---------------- Favorites & Playlists ---------------- */
  async function loadUserLocalData() {
    const favArr = (await OneSongDB.getKV('favorites', [])) || [];
    state.favorites = new Map(favArr.map((t) => [t.id, t]));
    el.favCountBadge.textContent = String(state.favorites.size);

    state.playlists = await OneSongDB.getAllPlaylists();
    renderPlaylistNav();

    const prefs = await OneSongDB.getKV('prefs', null);
    if (prefs) {
      state.volume = typeof prefs.volume === 'number' ? prefs.volume : 0.85;
      state.shuffle = !!prefs.shuffle;
      state.repeat = prefs.repeat || 'all';
      state.autoCache = prefs.autoCache === true;
      el.volumeBar.value = String(state.volume);
      el.autoCacheToggle.checked = state.autoCache;
      el.shuffleBtn.classList.toggle('active', state.shuffle);
      el.repeatBtn.classList.toggle('active', state.repeat !== 'off');
      el.repeatBtn.title = `Repeat: ${state.repeat}`;
    } else {
      el.autoCacheToggle.checked = state.autoCache;
    }
  }

  function savePrefs() {
    OneSongDB.setKV('prefs', {
      volume: state.volume,
      shuffle: state.shuffle,
      repeat: state.repeat,
      autoCache: state.autoCache,
    }).catch(() => {});
  }

  function saveSessionState() {
    if (state.currentTrack) {
      OneSongDB.setKV('lastTrack', stripTrackForStorage(state.currentTrack)).catch(() => {});
    }
  }

  async function toggleFavorite(track) {
    if (!track) return;
    if (state.favorites.has(track.id)) {
      state.favorites.delete(track.id);
      toast('Removed from Favorites');
    } else {
      state.favorites.set(track.id, stripTrackForStorage(track));
      toast(`Added to Favorites: ${track.title}`, 'success');
    }
    el.favCountBadge.textContent = String(state.favorites.size);
    await OneSongDB.setKV('favorites', Array.from(state.favorites.values()));
    updatePlayerButtons();
    renderTracks();
  }

  function openModal(title, renderFn) {
    el.modalTitle.textContent = title;
    el.modalBody.innerHTML = '';
    renderFn(el.modalBody);
    el.modalBackdrop.classList.remove('hidden');
  }

  function closeModal() {
    el.modalBackdrop.classList.add('hidden');
  }

  function openCreatePlaylistModal(onCreated = null) {
    openModal('Create Local Playlist', (body) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'e.g. Late Night Chill, Gym Mix...';
      input.maxLength = 60;
      const btn = document.createElement('button');
      btn.className = 'btn-primary';
      btn.textContent = 'Create Playlist';
      const submit = async () => {
        const name = input.value.trim();
        if (!name) return;
        const pl = { id: `pl_${Date.now()}`, name, tracks: [], createdAt: Date.now() };
        await OneSongDB.savePlaylist(pl);
        state.playlists.push(pl);
        renderPlaylistNav();
        closeModal();
        toast(`Created playlist "${name}"`, 'success');
        if (onCreated) onCreated(pl);
      };
      btn.onclick = submit;
      input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      body.append(input, btn);
      setTimeout(() => input.focus(), 30);
    });
  }

  function openAddToPlaylistModal(track) {
    openModal(`Add "${track.title}" to Playlist`, (body) => {
      if (state.playlists.length === 0) {
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'No playlists yet. Create one right now!';
        body.appendChild(p);
      } else {
        for (const pl of state.playlists) {
          const btn = document.createElement('button');
          btn.className = 'modal-list-btn';
          const exists = pl.tracks.some((t) => t.id === track.id);
          btn.innerHTML = `<span>${escHtml(pl.name)}</span><span class="muted">${exists ? 'Added ✓' : `${pl.tracks.length} songs`}</span>`;
          btn.onclick = async () => {
            if (!exists) {
              pl.tracks.push(stripTrackForStorage(track));
              await OneSongDB.savePlaylist(pl);
              toast(`Added to "${pl.name}"`, 'success');
              if (state.view === `playlist:${pl.id}`) renderTracks();
            }
            closeModal();
          };
          body.appendChild(btn);
        }
      }
      const createBtn = document.createElement('button');
      createBtn.className = 'btn-secondary';
      createBtn.textContent = '+ New Playlist';
      createBtn.onclick = () => {
        openCreatePlaylistModal(async (pl) => {
          pl.tracks.push(stripTrackForStorage(track));
          await OneSongDB.savePlaylist(pl);
          toast(`Added to "${pl.name}"`, 'success');
        });
      };
      body.appendChild(createBtn);
    });
  }

  function renderPlaylistNav() {
    el.playlistNavList.innerHTML = '';
    for (const pl of state.playlists) {
      const btn = document.createElement('button');
      btn.className = `playlist-nav-item ${state.view === `playlist:${pl.id}` ? 'active' : ''}`;
      btn.innerHTML = `<span class="playlist-nav-name">${escHtml(pl.name)}</span><span class="nav-badge">${pl.tracks.length}</span>`;
      btn.onclick = () => {
        setView(`playlist:${pl.id}`);
        el.sidebar.classList.remove('open');
      };
      el.playlistNavList.appendChild(btn);
    }
  }

  /* ---------------- UI Rendering ---------------- */
  function renderLanguageChips() {
    if (!el.languageChips) return;
    el.languageChips.innerHTML = '';
    for (const lang of LANGUAGES) {
      const btn = document.createElement('button');
      btn.className = `chip lang-chip ${state.language === lang ? 'active' : ''}`;
      btn.textContent = lang === 'All' ? 'All Languages' : lang;
      btn.onclick = () => {
        state.language = lang;
        renderLanguageChips();
        loadDiscoverTracks(false);
      };
      el.languageChips.appendChild(btn);
    }
  }

  function renderGenreChips() {
    el.genreChips.innerHTML = '';
    for (const g of GENRES) {
      const btn = document.createElement('button');
      btn.className = `chip ${state.genre === g ? 'active' : ''}`;
      btn.textContent = g;
      btn.onclick = () => {
        state.genre = g;
        renderGenreChips();
        loadDiscoverTracks(false);
      };
      el.genreChips.appendChild(btn);
    }
  }

  function getVisibleTracks() {
    if (state.view === 'discover') return state.discoverTracks;
    if (state.view === 'search') return state.searchTracks;
    if (state.view === 'offline') return state.offlineTracks;
    if (state.view === 'favorites') return Array.from(state.favorites.values());
    if (state.view.startsWith('playlist:')) {
      const id = state.view.slice('playlist:'.length);
      const pl = state.playlists.find((p) => p.id === id);
      return pl ? pl.tracks : [];
    }
    return [];
  }

  function updatePlayerButtons() {
    const t = state.currentTrack;
    const isFav = t && state.favorites.has(t.id);
    const isOffline = t && state.offlineIds.has(t.id);
    const isSaving = t && state.savingIds.has(t.id);

    el.playerFavBtn.classList.toggle('fav-active', !!isFav);
    el.playerOfflineBtn.classList.toggle('offline-saved', !!isOffline);
    el.playerOfflineBtn.innerHTML = isSaving
      ? '<div class="spinner-sm"></div>'
      : `<svg viewBox="0 0 24 24">${isOffline ? ICONS.check : ICONS.download}</svg>`;
    el.playerOfflineBtn.title = isOffline ? 'Saved offline (ready with no internet)' : 'Save full song offline';

    el.heroSaveBtn.disabled = !t || isSaving;
    el.heroSaveText.textContent = isSaving ? 'Saving...' : isOffline ? 'Saved Offline' : 'Save Offline';
    el.muteBtn.innerHTML = `<svg viewBox="0 0 24 24">${(state.muted || state.volume === 0) ? ICONS.volMute : ICONS.volHigh}</svg>`;
  }

  function updatePlayerUI() {
    const t = state.currentTrack;
    const art = getTrackArt(t);
    el.playerTitle.textContent = t ? t.title : 'OneSong';
    el.playerArtist.textContent = t ? `${t.artist}${state.offlineIds.has(t.id) ? ' • Offline Ready' : ''}` : 'Pick a song to play';
    el.playerArt.src = art;

    el.heroTitle.textContent = t ? t.title : (navigator.onLine ? 'Play Full Songs Instantly' : 'Offline Mode Ready');
    el.heroSubtitle.textContent = t
      ? `${t.artist} • ${t.genre || 'Music'}${state.offlineIds.has(t.id) ? ' • Saved Offline' : ' • Ad-Free Stream'}`
      : 'No login required. Plays online and saves offline automatically.';
    el.heroArtwork.src = art;
    el.heroEyebrow.textContent = t
      ? (state.offlineIds.has(t.id) ? 'OFFLINE READY • ZERO ADS' : 'FULL-LENGTH STREAM • ZERO ADS')
      : 'ONE-TAP FULL SONGS • ZERO ADS';

    const iconMarkup = state.isPlaying ? ICONS.pause : ICONS.play;
    el.playPauseIcon.innerHTML = iconMarkup;
    el.heroPlayIcon.innerHTML = iconMarkup;
    el.heroPlayText.textContent = state.isPlaying ? 'Pause' : 'Play Now';
    el.heroEq.classList.toggle('active', state.isPlaying);
    updatePlayerButtons();
  }

  /* ---------------- Live Synced Lyrics (LRCLIB + Offline Cache) ---------------- */
  function cleanTrackTitleForLyrics(rawTitle) {
    let t = String(rawTitle || '');
    try { t = decodeURIComponent(t); } catch {}
    t = t
      .replace(/^[0-9]{1,3}\s*[-–._]\s*/, '')
      .replace(/-?\s*sensongsmp3\.co/ig, '')
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/_/g, ' ')
      .split(/\s*[|–—]\s*/)[0]
      .replace(/\b(official|video|audio|lyrics?|lyric|telugu|tamil|hindi|english|full\s*song|song|mp3|320k|128k|256kbps|cbr|hq|hd|version|remix|edit|cover|from|pushpa|rrr|bahubali|baahubali|devara|salaar|kalki|songs?)\b/ig, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return t || String(rawTitle || '').replace(/_/g, ' ').trim();
  }

  function parseLrc(lrcText) {
    const lines = [];
    const rawLines = String(lrcText || '').split(/\r?\n/);
    const timeRe = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const raw of rawLines) {
      let match;
      const times = [];
      while ((match = timeRe.exec(raw)) !== null) {
        const min = Number(match[1]);
        const sec = Number(match[2]);
        const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
        times.push(min * 60 + sec + frac);
      }
      const text = raw.replace(timeRe, '').trim();
      if (times.length && text) {
        for (const tm of times) lines.push({ time: tm, text });
      }
    }
    lines.sort((a, b) => a.time - b.time);
    return lines;
  }

  function renderLyricsLines(lines, { synced = false, badge = '', rawText = '', track = state.currentTrack } = {}) {
    state.lyricsLines = lines;
    state.lyricsSynced = synced;
    state.activeLyricIndex = -1;
    state.lyricsRawText = rawText;

    if (badge) {
      el.lyricsModeBadge.textContent = badge;
      el.lyricsModeBadge.classList.remove('hidden');
    } else {
      el.lyricsModeBadge.classList.add('hidden');
    }

    el.lyricsNowMeta.textContent = track ? `${track.title} • ${track.artist}` : 'Play any song to see its lyrics here.';
    el.lyricsBody.innerHTML = '';

    if (!lines.length) {
      el.lyricsBody.innerHTML = `
        <p class="muted lyrics-empty">No lyrics found yet for this track.<br/>Try searching the short song name above (e.g. <strong>Naatu Naatu</strong>) or click <strong>Edit</strong> to paste lyrics.</p>
      `;
      return;
    }

    lines.forEach((line, idx) => {
      const div = document.createElement('div');
      div.className = `lyric-line ${synced ? 'synced' : ''}`;
      div.dataset.idx = String(idx);
      div.textContent = line.text || ' ';
      if (synced && Number.isFinite(line.time)) {
        div.title = `Jump to ${fmtTime(line.time)}`;
        div.onclick = () => {
          if (Number.isFinite(el.audio.duration)) {
            el.audio.currentTime = line.time;
            if (el.audio.paused) el.audio.play().catch(() => {});
          }
        };
      }
      el.lyricsBody.appendChild(div);
    });
    updateActiveLyricLine(el.audio.currentTime || 0);
  }

  function updateActiveLyricLine(currentSec) {
    if (!state.lyricsSynced || !state.lyricsLines.length || el.lyricsDrawer.classList.contains('closed')) return;
    let activeIdx = -1;
    for (let i = 0; i < state.lyricsLines.length; i++) {
      if (currentSec >= state.lyricsLines[i].time - 0.15) activeIdx = i;
      else break;
    }
    if (activeIdx === state.activeLyricIndex) return;
    const prev = el.lyricsBody.querySelector('.lyric-line.active');
    if (prev) prev.classList.remove('active');
    state.activeLyricIndex = activeIdx;
    if (activeIdx >= 0) {
      const node = el.lyricsBody.querySelector(`.lyric-line[data-idx="${activeIdx}"]`);
      if (node) {
        node.classList.add('active');
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function applyLyricsRecord(rec, track, badgeOverride = '') {
    if (!rec) {
      renderLyricsLines([], { track });
      return;
    }
    if (rec.syncedLyrics) {
      const parsed = parseLrc(rec.syncedLyrics);
      if (parsed.length) {
        renderLyricsLines(parsed, { synced: true, badge: badgeOverride || 'Synced', rawText: rec.syncedLyrics, track });
        return;
      }
    }
    if (rec.plainLyrics) {
      const lines = String(rec.plainLyrics).split(/\r?\n/).map((text) => ({ time: null, text }));
      renderLyricsLines(lines, { synced: false, badge: badgeOverride || 'Plain', rawText: rec.plainLyrics, track });
      return;
    }
    renderLyricsLines([], { track });
  }

  async function saveLyricsCache(trackId, rec) {
    if (!trackId) return;
    await OneSongDB.setKV(`lyrics_${trackId}`, rec).catch(() => {});
  }

  async function loadLyricsForTrack(track) {
    if (!track) {
      el.lyricsNowMeta.textContent = 'Play any song to see its lyrics here.';
      el.lyricsBody.innerHTML = '<p class="muted lyrics-empty">Click a song to load live synced or plain lyrics automatically.</p>';
      el.lyricsModeBadge.classList.add('hidden');
      return;
    }
    state.lyricsTrackId = track.id;
    const cleanQ = cleanTrackTitleForLyrics(track.title);
    el.lyricsSearchInput.value = cleanQ;
    el.lyricsNowMeta.textContent = `${track.title} • ${track.artist}`;
    el.lyricsModeBadge.classList.add('hidden');

    // 1. Check offline IndexedDB cache first
    const cached = await OneSongDB.getKV(`lyrics_${track.id}`, null);
    if (cached && (cached.syncedLyrics || cached.plainLyrics)) {
      applyLyricsRecord(cached, track, cached.syncedLyrics ? 'Synced • Offline' : 'Offline');
      return;
    }

    if (!navigator.onLine) {
      renderLyricsLines([], { track });
      el.lyricsBody.innerHTML = '<p class="muted lyrics-empty">You are offline and lyrics were not saved yet for this song. Click <strong>Edit</strong> to paste custom lyrics.</p>';
      return;
    }

    el.lyricsBody.innerHTML = '<div style="padding:36px 0;text-align:center;"><div class="spinner"></div><p class="muted" style="margin-top:10px;font-size:12.5px;">Finding lyrics...</p></div>';

    try {
      const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(cleanQ)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      if (state.currentTrack && state.currentTrack.id !== track.id) return;

      const items = Array.isArray(list) ? list.filter((x) => x && (x.syncedLyrics || x.plainLyrics)) : [];
      if (!items.length) {
        renderLyricsLines([], { track });
        return;
      }
      // Prefer synced lyrics + closest duration match
      items.sort((a, b) => {
        const aSync = a.syncedLyrics ? 1 : 0;
        const bSync = b.syncedLyrics ? 1 : 0;
        if (bSync !== aSync) return bSync - aSync;
        if (track.duration > 0) {
          return Math.abs((a.duration || 0) - track.duration) - Math.abs((b.duration || 0) - track.duration);
        }
        return 0;
      });
      const best = items[0];
      const rec = {
        trackName: best.trackName || track.title,
        artistName: best.artistName || track.artist,
        syncedLyrics: best.syncedLyrics || '',
        plainLyrics: best.plainLyrics || '',
      };
      await saveLyricsCache(track.id, rec);
      applyLyricsRecord(rec, track);
    } catch (err) {
      el.lyricsBody.innerHTML = `<p class="muted lyrics-empty">Could not load lyrics (${escHtml(err.message)}). Try searching manually above or click <strong>Edit</strong>.</p>`;
    }
  }

  async function searchLyricsManually(query) {
    const q = (query || '').trim();
    if (!q) return;
    if (!navigator.onLine) {
      toast('Offline — cannot search online lyrics', 'error');
      return;
    }
    el.lyricsBody.innerHTML = '<div style="padding:36px 0;text-align:center;"><div class="spinner"></div><p class="muted" style="margin-top:10px;font-size:12.5px;">Searching lyrics...</p></div>';
    try {
      const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      const items = (Array.isArray(list) ? list : []).filter((x) => x && (x.syncedLyrics || x.plainLyrics)).slice(0, 12);
      if (!items.length) {
        renderLyricsLines([], { track: state.currentTrack });
        return;
      }
      const wrap = document.createElement('div');
      wrap.className = 'lyric-match-list';
      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.className = 'lyric-match-btn';
        const dur = item.duration ? fmtTime(item.duration) : '';
        btn.innerHTML = `
          <div class="lyric-match-title">${escHtml(item.trackName || q)}</div>
          <div class="lyric-match-sub">${escHtml(item.artistName || 'Unknown')}${dur ? ` • ${dur}` : ''}${item.syncedLyrics ? ' • Synced' : ' • Plain'}</div>
        `;
        btn.onclick = async () => {
          const rec = {
            trackName: item.trackName || q,
            artistName: item.artistName || '',
            syncedLyrics: item.syncedLyrics || '',
            plainLyrics: item.plainLyrics || '',
          };
          if (state.currentTrack) await saveLyricsCache(state.currentTrack.id, rec);
          applyLyricsRecord(rec, state.currentTrack, item.syncedLyrics ? 'Synced • Saved' : 'Saved');
          toast('Lyrics saved for offline use!', 'success');
        };
        wrap.appendChild(btn);
      });
      el.lyricsBody.innerHTML = '';
      el.lyricsBody.appendChild(wrap);
    } catch (err) {
      el.lyricsBody.innerHTML = `<p class="muted lyrics-empty">Search failed: ${escHtml(err.message)}</p>`;
    }
  }

  function toggleLyricsDrawer(forceOpen = null) {
    const isClosed = el.lyricsDrawer.classList.contains('closed');
    const shouldOpen = forceOpen === null ? isClosed : forceOpen;
    if (shouldOpen) {
      el.queueDrawer.classList.add('closed');
      el.lyricsDrawer.classList.remove('closed');
      el.lyricsToggleBtn.classList.add('active');
      if (state.currentTrack && state.lyricsTrackId !== state.currentTrack.id) {
        loadLyricsForTrack(state.currentTrack);
      }
    } else {
      el.lyricsDrawer.classList.add('closed');
      el.lyricsToggleBtn.classList.remove('active');
    }
  }

  function openEditLyricsModal() {
    if (!state.currentTrack) {
      toast('Play or pick a song first');
      return;
    }
    openModal(`Edit Lyrics — ${state.currentTrack.title}`, (body) => {
      const hint = document.createElement('p');
      hint.className = 'muted';
      hint.style.margin = '0';
      hint.style.fontSize = '12.5px';
      hint.textContent = 'Paste plain lyrics or time-stamped [mm:ss] LRC lyrics. Saved offline in your browser.';
      const ta = document.createElement('textarea');
      ta.className = 'lyrics-textarea';
      ta.value = state.lyricsRawText || '';
      ta.placeholder = 'Paste song lyrics here...';
      const saveBtn = document.createElement('button');
      saveBtn.className = 'btn-primary';
      saveBtn.textContent = 'Save Lyrics Offline';
      saveBtn.onclick = async () => {
        const text = ta.value.trim();
        const isLrc = /\[\d{1,2}:\d{2}/.test(text);
        const rec = {
          trackName: state.currentTrack.title,
          artistName: state.currentTrack.artist,
          syncedLyrics: isLrc ? text : '',
          plainLyrics: isLrc ? '' : text,
        };
        await saveLyricsCache(state.currentTrack.id, rec);
        applyLyricsRecord(rec, state.currentTrack, isLrc ? 'Synced • Custom' : 'Custom • Offline');
        closeModal();
        toast('Custom lyrics saved offline!', 'success');
      };
      body.append(hint, ta, saveBtn);
      setTimeout(() => ta.focus(), 30);
    });
  }

  /* ---------------- Queue ---------------- */
  function renderQueue() {
    el.queueList.innerHTML = '';
    if (!state.queue.length) {
      el.queueList.innerHTML = '<p class="muted" style="text-align:center;padding:24px 12px;font-size:13px;">Your queue is empty.</p>';
      return;
    }
    state.queue.forEach((t, idx) => {
      const div = document.createElement('div');
      div.className = `queue-item ${state.currentTrack && state.currentTrack.id === t.id && idx === state.queueIndex ? 'playing' : ''}`;
      div.innerHTML = `
        <img src="${escHtml(getTrackArt(t))}" alt="" loading="lazy" />
        <div style="min-width:0">
          <div class="queue-item-title">${escHtml(t.title)}</div>
          <div class="queue-item-artist">${escHtml(t.artist)}</div>
        </div>
        <button class="icon-btn-sm" title="Remove from queue" aria-label="Remove">
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      `;
      div.onclick = (e) => {
        if (e.target.closest('button')) return;
        state.queueIndex = idx;
        state.currentTrack = t;
        loadAndPlayCurrent(true);
      };
      div.querySelector('button').onclick = (e) => {
        e.stopPropagation();
        state.queue.splice(idx, 1);
        if (idx < state.queueIndex) state.queueIndex--;
        renderQueue();
      };
      el.queueList.appendChild(div);
    });
  }

  function renderTracks() {
    const container = el.tracksContainer;
    el.languageChips.classList.toggle('hidden', state.view !== 'discover');
    el.genreChips.classList.toggle('hidden', state.view !== 'discover' || state.language !== 'All');
    el.viewHeaderActions.innerHTML = '';

    if (state.view === 'discover') {
      const timeLabels = { week: 'This Week', month: 'This Month', year: 'This Year', allTime: 'All Time' };
      el.viewTitle.textContent = state.language !== 'All'
        ? `${state.language} Full Songs (${state.discoverTracks.length})`
        : (state.genre === 'All' ? `New Trending Full Songs (${state.discoverTracks.length})` : `Trending ${state.genre} (${state.discoverTracks.length})`);
      el.viewSubtitle.textContent = navigator.onLine
        ? (state.language !== 'All'
            ? `All full-length ${state.language} songs from Audius + Internet Archive • Zero ads, no login`
            : `Fresh trending tracks (${timeLabels[state.trendingTime] || 'This Week'}) • Click any song or search above`)
        : 'Offline — search or pick from your saved songs (auto-play is off)';

      if (state.language === 'All' && navigator.onLine) {
        const tabs = document.createElement('div');
        tabs.className = 'time-tabs';
        [['week', 'This Week'], ['month', 'This Month'], ['year', 'This Year'], ['allTime', 'All Time']].forEach(([val, label]) => {
          const b = document.createElement('button');
          b.className = `time-tab ${state.trendingTime === val ? 'active' : ''}`;
          b.textContent = label;
          b.onclick = () => {
            state.trendingTime = val;
            loadDiscoverTracks(false);
          };
          tabs.appendChild(b);
        });
        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'btn-secondary btn-sm';
        refreshBtn.textContent = '↻ Refresh';
        refreshBtn.onclick = () => loadDiscoverTracks(false);
        el.viewHeaderActions.append(tabs, refreshBtn);
      } else if (navigator.onLine) {
        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'btn-secondary btn-sm';
        refreshBtn.textContent = `↻ Refresh ${state.language}`;
        refreshBtn.onclick = () => loadDiscoverTracks(false);
        el.viewHeaderActions.appendChild(refreshBtn);
      }
    } else if (state.view === 'search') {
      el.viewTitle.textContent = state.searchQuery ? `Top ${state.searchTracks.length} Songs for "${state.searchQuery}"` : 'Search Music';
      const srcLabel = state.source === 'archive' ? 'Internet Archive' : state.source === 'audius' ? 'Audius' : 'Audius + Archive.org';
      el.viewSubtitle.textContent = `Ranked Top 50 full-length matches • Source: ${srcLabel} + Offline Library`;
    } else if (state.view === 'offline') {
      el.viewTitle.textContent = 'Offline Library';
      el.viewSubtitle.textContent = `${state.offlineTracks.length} song${state.offlineTracks.length === 1 ? '' : 's'} playable with zero internet`;
      const addBtn = document.createElement('button');
      addBtn.className = 'btn-secondary btn-sm';
      addBtn.textContent = '+ Import Audio Files';
      addBtn.onclick = () => el.fileInput.click();
      el.viewHeaderActions.appendChild(addBtn);
    } else if (state.view === 'favorites') {
      el.viewTitle.textContent = 'Favorites';
      el.viewSubtitle.textContent = 'Saved locally in your browser — no account needed';
    } else if (state.view.startsWith('playlist:')) {
      const id = state.view.slice('playlist:'.length);
      const pl = state.playlists.find((p) => p.id === id);
      el.viewTitle.textContent = pl ? pl.name : 'Playlist';
      el.viewSubtitle.textContent = pl ? `${pl.tracks.length} song${pl.tracks.length === 1 ? '' : 's'} • Local playlist` : '';
      if (pl) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn-secondary btn-sm';
        delBtn.style.color = '#f87171';
        delBtn.textContent = 'Delete Playlist';
        delBtn.onclick = async () => {
          await OneSongDB.deletePlaylist(pl.id);
          state.playlists = state.playlists.filter((p) => p.id !== pl.id);
          renderPlaylistNav();
          setView('discover');
          toast(`Deleted "${pl.name}"`);
        };
        el.viewHeaderActions.appendChild(delBtn);
      }
    }

    if (state.isLoadingView) {
      container.innerHTML = `<div class="empty-state"><div class="spinner"></div><p style="margin-top:12px;">Loading full songs...</p></div>`;
      return;
    }

    const tracks = getVisibleTracks();
    if (!tracks.length) {
      const isOfflineView = state.view === 'offline';
      container.innerHTML = `
        <div class="empty-state">
          <h3>${isOfflineView ? 'No Offline Songs Yet' : state.view === 'search' ? 'Search for any song or artist' : 'Nothing here yet'}</h3>
          <p>${isOfflineView
            ? 'Drop MP3/WAV/FLAC files here, import from your PC, or click the Save Offline icon on any streamed song.'
            : 'Use the search bar above or go back to Discover to play full songs immediately.'}</p>
          <div class="empty-actions">
            ${isOfflineView ? `<button class="btn-primary btn-sm" id="emptyImportBtn">Import Audio Files</button>` : ''}
            <button class="btn-secondary btn-sm" id="emptyDiscoverBtn">Browse Discover</button>
          </div>
        </div>
      `;
      const ei = $('emptyImportBtn');
      if (ei) ei.onclick = () => el.fileInput.click();
      const ed = $('emptyDiscoverBtn');
      if (ed) ed.onclick = () => setView('discover');
      return;
    }

    container.innerHTML = '';
    tracks.forEach((track, idx) => {
      const isCurrent = state.currentTrack && state.currentTrack.id === track.id;
      const isOffline = state.offlineIds.has(track.id);
      const isSaving = state.savingIds.has(track.id);
      const isFav = state.favorites.has(track.id);

      const badges = ['<span class="badge-mini badge-full">Full</span>'];
      if (track.isNew) badges.push('<span class="badge-mini badge-new">New</span>');
      if (track.isLocal) badges.push('<span class="badge-mini badge-local">Local</span>');
      else if (isOffline) badges.push('<span class="badge-mini badge-offline">Offline</span>');
      if (track.source === 'archive') badges.push('<span class="badge-mini badge-archive">Archive</span>');

      const row = document.createElement('div');
      row.className = `track-row ${isCurrent ? 'playing' : ''}`;
      row.innerHTML = `
        <div class="track-idx">${isCurrent && state.isPlaying ? '♪' : idx + 1}</div>
        <img class="track-thumb" src="${escHtml(getTrackArt(track))}" alt="" loading="lazy" onerror="this.src='${FALLBACK_ART}'" />
        <div class="track-main">
          <div class="track-title">
            <span style="overflow:hidden;text-overflow:ellipsis;">${escHtml(track.title)}</span>
            ${badges.join('')}
          </div>
          <div class="track-artist">${escHtml(track.artist)}</div>
        </div>
        <div class="track-genre">${escHtml(track.genre || 'Music')}</div>
        <div class="track-duration">${track.duration ? fmtTime(track.duration) : 'Full'}</div>
        <div class="track-actions">
          <button class="icon-btn-sm ${isFav ? 'fav-active' : ''}" data-action="fav" title="Favorite">
            <svg viewBox="0 0 24 24">${ICONS.heart}</svg>
          </button>
          <button class="icon-btn-sm ${isOffline ? 'offline-saved' : ''}" data-action="offline" title="${isOffline ? (track.isLocal ? 'Delete local file' : 'Remove offline copy') : 'Save offline'}">
            ${isSaving ? '<div class="spinner-sm"></div>' : `<svg viewBox="0 0 24 24">${isOffline ? (state.view === 'offline' ? ICONS.trash : ICONS.check) : ICONS.download}</svg>`}
          </button>
          <button class="icon-btn-sm" data-action="playlist" title="Add to playlist">
            <svg viewBox="0 0 24 24">${ICONS.plus}</svg>
          </button>
        </div>
      `;

      row.onclick = (e) => {
        const actionBtn = e.target.closest('button[data-action]');
        if (actionBtn) {
          e.stopPropagation();
          const act = actionBtn.dataset.action;
          if (act === 'fav') toggleFavorite(track);
          else if (act === 'offline') {
            if (isOffline && (state.view === 'offline' || track.isLocal)) removeOfflineTrack(track.id);
            else if (!isOffline) saveTrackOffline(track);
          } else if (act === 'playlist') openAddToPlaylistModal(track);
          return;
        }
        playTrack(track, tracks, true);
      };

      container.appendChild(row);
    });
  }

  function setView(view) {
    state.view = view;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    renderPlaylistNav();
    renderTracks();
  }

  /* ---------------- Data Loaders ---------------- */
  function filterLanguageNoise(tracks, hint) {
    const h = (hint || '').toLowerCase();
    if (h.includes('hindi')) {
      return tracks.filter((t) => !/\bhindia\b/i.test(`${t.title} ${t.artist}`));
    }
    if (h === 'telugu') {
      const junk = /\b(tengu|tehgu|tell\s*u|trollwood|telum|only the cats|aladdin rockabye)\b/i;
      return tracks.filter((t) => !junk.test(`${t.title} ${t.artist}`));
    }
    return tracks;
  }

  function sortMultiLanguageTracks(tracks) {
    // Prefer Audius (verified durations & instant playability) + newer releases first
    return tracks.sort((a, b) => {
      if (a.source !== b.source) return a.source === 'audius' ? -1 : 1;
      if ((b.releaseTs || 0) !== (a.releaseTs || 0)) return (b.releaseTs || 0) - (a.releaseTs || 0);
      return 0;
    });
  }

  async function fetchMultiLanguageTracks(lang, onProgress = null) {
    const queries = LANGUAGE_QUERIES[lang] || [lang];
    const results = [];
    const seen = new Set();

    const mergeGroups = (groups) => {
      for (const grp of groups) {
        for (const t of grp) {
          if (!seen.has(t.id) && !isHiddenTrack(t) && (t.duration === 0 || t.duration >= 90)) {
            seen.add(t.id);
            results.push(t);
          }
        }
      }
      const cleaned = sortMultiLanguageTracks(filterLanguageNoise(results.slice(), lang));
      return cleaned;
    };

    // Wave 1: core queries + Internet Archive page 1 (fast first paint!)
    const wave1Queries = queries.slice(0, 8);
    const wave2Queries = queries.slice(8);

    const wave1Tasks = wave1Queries.map((q) => fetchAudiusSearch(q).catch(() => []));
    wave1Tasks.push(fetchArchiveSearch(`${lang} song`, 100, 1).catch(() => []));
    const wave1Groups = await Promise.all(wave1Tasks);
    let merged = mergeGroups(wave1Groups);
    if (onProgress && state.language === lang && state.view === 'discover') {
      onProgress(merged);
    }

    // Wave 2: extended movies/composers/singers + Internet Archive page 2 & Telugu music
    if (wave2Queries.length || lang === 'Telugu') {
      const wave2Tasks = wave2Queries.map((q) => fetchAudiusSearch(q).catch(() => []));
      wave2Tasks.push(fetchArchiveSearch(`${lang} music`, 100, 1).catch(() => []));
      wave2Tasks.push(fetchArchiveSearch(`${lang} songs`, 100, 2).catch(() => []));
      const wave2Groups = await Promise.all(wave2Tasks);
      merged = mergeGroups(wave2Groups);
      if (onProgress && state.language === lang && state.view === 'discover') {
        onProgress(merged);
      }
    }

    return merged;
  }

  async function loadDiscoverTracks(autoStartFirst = false) {
    if (!navigator.onLine) {
      state.discoverTracks = state.offlineTracks.slice();
      state.isLoadingView = false;
      renderTracks();
      return;
    }

    const reqLang = state.language;
    state.isLoadingView = true;
    renderTracks();
    try {
      const tracks = reqLang !== 'All'
        ? await fetchMultiLanguageTracks(reqLang, (partial) => {
            if (state.language !== reqLang || state.view !== 'discover') return;
            state.discoverTracks = partial;
            state.isLoadingView = false;
            renderTracks();
          })
        : await fetchAudiusTrending(state.genre);
      if (state.language !== reqLang) return;
      state.discoverTracks = tracks;
      state.isLoadingView = false;
      renderTracks();

      if (autoStartFirst && !state.triedInitialAutoplay && tracks.length) {
        state.triedInitialAutoplay = true;
        await playTrack(tracks[0], tracks, true);
      }
    } catch (err) {
      state.isLoadingView = false;
      if (state.offlineTracks.length) {
        state.discoverTracks = state.offlineTracks.slice();
        toast('Online API unreachable — showing offline library', 'error');
        renderTracks();
      } else {
        try {
          const arch = await fetchArchiveSearch(state.language !== 'All' ? state.language : '');
          state.discoverTracks = arch;
          renderTracks();
        } catch {
          renderTracks();
          toast(`Could not load music: ${err.message}`, 'error');
        }
      }
    }
  }

  function rankBySearchWords(tracks, query) {
    const q = (query || '').trim().toLowerCase();
    const words = q.split(/\s+/).filter((w) => w.length >= 2);
    if (!words.length) return tracks.slice(0, 50);

    const score = (t) => {
      const title = (t.title || '').toLowerCase();
      const artist = (t.artist || '').toLowerCase();
      const genre = (t.genre || '').toLowerCase();
      const hay = `${title} ${artist} ${genre}`;

      let s = 0;
      if (title === q) s += 120;
      else if (title.startsWith(q)) s += 80;
      else if (title.includes(q)) s += 55;
      else if (hay.includes(q)) s += 30;

      let matchedWords = 0;
      for (const w of words) {
        if (title.includes(w)) { s += 20; matchedWords++; }
        else if (artist.includes(w)) { s += 10; matchedWords++; }
        else if (genre.includes(w)) { s += 5; matchedWords++; }
      }
      if (matchedWords === words.length) s += 25;
      if (t.isLocal) s += 8;
      if (t.source === 'audius') s += 4; // Audius provides verified duration metadata immediately
      return s;
    };

    return tracks
      .filter((t) => !isHiddenTrack(t))
      .map((t) => ({ t, s: score(t) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 50)
      .map((x) => x.t);
  }

  async function runSearch(query, { autoPlayFirst = true } = {}) {
    state.searchQuery = query.trim();
    setView('search');
    if (!state.searchQuery) {
      state.searchTracks = [];
      renderTracks();
      return;
    }

    const qLower = state.searchQuery.toLowerCase();
    const localMatches = state.offlineTracks.filter((t) =>
      t.title.toLowerCase().includes(qLower) || t.artist.toLowerCase().includes(qLower)
    );

    if (!navigator.onLine) {
      state.searchTracks = localMatches;
      renderTracks();
      if (autoPlayFirst && localMatches.length) {
        await playTrack(localMatches[0], localMatches, true);
      } else if (!localMatches.length) {
        toast(`Offline: no saved song matches "${state.searchQuery}"`, 'error');
      }
      return;
    }

    state.isLoadingView = true;
    renderTracks();
    try {
      let remote = [];
      if (state.source === 'archive') {
        remote = await fetchArchiveSearch(state.searchQuery);
      } else if (state.source === 'audius') {
        remote = await fetchAudiusSearch(state.searchQuery);
      } else {
        // "all" source: search Audius + Internet Archive in parallel for Telugu, Tamil, Hindi & English
        const [audRes, arcRes] = await Promise.all([
          fetchAudiusSearch(state.searchQuery).catch(() => []),
          fetchArchiveSearch(state.searchQuery).catch(() => []),
        ]);
        remote = [...audRes, ...arcRes];
      }
      remote = filterLanguageNoise(remote, state.searchQuery);

      const seen = new Set(localMatches.map((t) => t.id));
      const merged = [...localMatches, ...remote.filter((t) => !seen.has(t.id))];
      state.searchTracks = rankBySearchWords(merged, state.searchQuery);
    } catch (err) {
      state.searchTracks = rankBySearchWords(localMatches, state.searchQuery);
      toast(`Search error: ${err.message}`, 'error');
    } finally {
      state.isLoadingView = false;
      renderTracks();
    }

    // Play ONLY the songs matching what the user searched!
    if (autoPlayFirst) {
      if (state.searchTracks.length) {
        state.queue = state.searchTracks.slice();
        state.queueIndex = 0;
        state.currentTrack = state.searchTracks[0];
        await loadAndPlayCurrent(true);
      } else {
        stopPlayback();
        toast(`No songs found for "${state.searchQuery}"`, 'error');
      }
    }
  }

  /* ---------------- Event Wiring ---------------- */
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.onclick = () => {
        setView(btn.dataset.view);
        el.sidebar.classList.remove('open');
      };
    });

    el.mobileMenuBtn.onclick = () => el.sidebar.classList.toggle('open');

    el.searchForm.onsubmit = (e) => {
      e.preventDefault();
      runSearch(el.searchInput.value, { autoPlayFirst: true });
    };
    el.sourceSelect.value = state.source;
    el.sourceSelect.onchange = () => {
      state.source = el.sourceSelect.value;
      if (state.view === 'search' && state.searchQuery) runSearch(state.searchQuery, { autoPlayFirst: false });
    };

    el.importFilesBtn.onclick = () => el.fileInput.click();
    el.importFolderBtn.onclick = () => el.folderInput.click();
    el.fileInput.onchange = (e) => {
      importLocalFiles(e.target.files);
      e.target.value = '';
    };
    el.folderInput.onchange = (e) => {
      importLocalFiles(e.target.files);
      e.target.value = '';
    };

    el.autoCacheToggle.onchange = () => {
      state.autoCache = el.autoCacheToggle.checked;
      savePrefs();
      toast(state.autoCache ? 'Auto-save offline enabled' : 'Auto-save offline paused');
    };

    el.clearCacheBtn.onclick = async () => {
      await OneSongDB.clearCachedRemoteTracks();
      await refreshOfflineLibrary();
      renderTracks();
      updatePlayerButtons();
      toast('Cleared cached streamed songs (local files kept)');
    };

    el.createPlaylistBtn.onclick = () => openCreatePlaylistModal();
    el.modalCloseBtn.onclick = closeModal;
    el.modalBackdrop.onclick = (e) => { if (e.target === el.modalBackdrop) closeModal(); };

    el.autoplayStartBtn.onclick = () => togglePlayPause();
    el.heroPlayBtn.onclick = () => togglePlayPause();
    el.heroSaveBtn.onclick = () => {
      if (state.currentTrack) saveTrackOffline(state.currentTrack);
    };
    if (el.heroLyricsBtn) el.heroLyricsBtn.onclick = () => toggleLyricsDrawer(true);
    el.heroShuffleAllBtn.onclick = () => {
      const list = getVisibleTracks();
      if (!list.length) return;
      state.shuffle = true;
      el.shuffleBtn.classList.add('active');
      const pick = list[Math.floor(Math.random() * list.length)];
      playTrack(pick, list, true);
      savePrefs();
    };

    el.playPauseBtn.onclick = () => togglePlayPause();
    if (el.stopBtn) el.stopBtn.onclick = () => stopPlayback();
    el.nextBtn.onclick = () => playNext();
    el.prevBtn.onclick = () => playPrev();
    el.playerFavBtn.onclick = () => toggleFavorite(state.currentTrack);
    el.playerOfflineBtn.onclick = () => {
      if (!state.currentTrack) return;
      if (!state.offlineIds.has(state.currentTrack.id)) saveTrackOffline(state.currentTrack);
      else toast('Already saved offline!', 'success');
    };
    el.exportTrackBtn.onclick = () => exportCurrentTrack();

    el.shuffleBtn.onclick = () => {
      state.shuffle = !state.shuffle;
      el.shuffleBtn.classList.toggle('active', state.shuffle);
      savePrefs();
      toast(state.shuffle ? 'Shuffle On' : 'Shuffle Off');
    };

    el.repeatBtn.onclick = () => {
      const order = ['off', 'all', 'one'];
      state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
      el.repeatBtn.classList.toggle('active', state.repeat !== 'off');
      el.repeatBtn.title = `Repeat: ${state.repeat}`;
      savePrefs();
      toast(`Repeat: ${state.repeat.toUpperCase()}`);
    };

    el.muteBtn.onclick = () => {
      state.muted = !state.muted;
      el.audio.volume = state.muted ? 0 : state.volume;
      updatePlayerButtons();
    };

    el.volumeBar.oninput = () => {
      state.volume = Number(el.volumeBar.value);
      state.muted = state.volume === 0;
      el.audio.volume = state.volume;
      updatePlayerButtons();
      savePrefs();
    };

    el.seekBar.oninput = () => {
      isSeeking = true;
      const pct = Number(el.seekBar.value) / 100;
      if (Number.isFinite(el.audio.duration)) {
        el.currentTime.textContent = fmtTime(pct * el.audio.duration);
      }
    };
    el.seekBar.onchange = () => {
      const pct = Number(el.seekBar.value) / 100;
      if (Number.isFinite(el.audio.duration)) {
        el.audio.currentTime = pct * el.audio.duration;
      }
      isSeeking = false;
    };

    el.lyricsToggleBtn.onclick = () => toggleLyricsDrawer();
    el.closeLyricsBtn.onclick = () => toggleLyricsDrawer(false);
    el.editLyricsBtn.onclick = () => openEditLyricsModal();
    el.lyricsSearchForm.onsubmit = (e) => {
      e.preventDefault();
      searchLyricsManually(el.lyricsSearchInput.value);
    };
    el.queueToggleBtn.onclick = () => {
      const opening = el.queueDrawer.classList.contains('closed');
      if (opening) toggleLyricsDrawer(false);
      el.queueDrawer.classList.toggle('closed');
    };
    el.closeQueueBtn.onclick = () => el.queueDrawer.classList.add('closed');
    el.clearQueueBtn.onclick = () => {
      state.queue = state.currentTrack ? [state.currentTrack] : [];
      state.queueIndex = state.currentTrack ? 0 : -1;
      renderQueue();
    };

    // HTML5 Audio events
    el.audio.addEventListener('play', () => {
      state.isPlaying = true;
      updatePlayerUI();
      renderTracks();
    });
    el.audio.addEventListener('pause', () => {
      state.isPlaying = false;
      updatePlayerUI();
      renderTracks();
    });
    el.audio.addEventListener('timeupdate', () => {
      if (isSeeking) return;
      const dur = el.audio.duration;
      const cur = el.audio.currentTime;
      el.currentTime.textContent = fmtTime(cur);
      el.totalTime.textContent = Number.isFinite(dur) ? fmtTime(dur) : '0:00';
      el.seekBar.value = Number.isFinite(dur) && dur > 0 ? String((cur / dur) * 100) : '0';
      updateActiveLyricLine(cur);
    });
    el.audio.addEventListener('ended', () => playNext());
    el.audio.addEventListener('error', () => {
      if (!state.currentTrack) return;
      toast(`Skipping unavailable track: ${state.currentTrack.title}`, 'error');
      if (state.queue.length > 1) {
        setTimeout(() => playNext(), 700);
      }
    });

    // Global Drag & Drop for local offline audio files
    let dragCounter = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      el.dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) el.dropOverlay.classList.add('hidden');
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      el.dropOverlay.classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        importLocalFiles(e.dataTransfer.files);
      }
    });

    // First-gesture auto-resume if browser blocked unmuted autoplay on open
    const unlockAutoplay = () => {
      if (state.autoplayBlocked && state.currentTrack && el.audio.paused) {
        el.audio.play().then(() => {
          state.isPlaying = true;
          state.autoplayBlocked = false;
          el.autoplayBanner.classList.add('hidden');
          updatePlayerUI();
        }).catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlockAutoplay, { once: true });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
      else if (e.key === '/') { e.preventDefault(); el.searchInput.focus(); }
      else if (e.key === 'n' || e.key === 'N') playNext();
      else if (e.key === 'p' || e.key === 'P') playPrev();
      else if (e.key === 'm' || e.key === 'M') el.muteBtn.click();
      else if (e.key === 'l' || e.key === 'L') toggleFavorite(state.currentTrack);
      else if (e.code === 'ArrowRight' && Number.isFinite(el.audio.duration)) {
        el.audio.currentTime = Math.min(el.audio.duration, el.audio.currentTime + 5);
      } else if (e.code === 'ArrowLeft') {
        el.audio.currentTime = Math.max(0, el.audio.currentTime - 5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        state.volume = Math.min(1, state.volume + 0.05);
        el.volumeBar.value = String(state.volume);
        el.audio.volume = state.volume;
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        state.volume = Math.max(0, state.volume - 0.05);
        el.volumeBar.value = String(state.volume);
        el.audio.volume = state.volume;
      }
    });

    // Online / offline transitions
    window.addEventListener('online', () => {
      updateNetworkUI();
      toast('Back online — full-song streaming active!', 'success');
      if (state.view === 'discover' && state.discoverTracks.length === 0) {
        loadDiscoverTracks(false);
      }
    });
    window.addEventListener('offline', () => {
      updateNetworkUI();
      toast('Offline mode — playing from your Offline Library');
      renderTracks();
    });

    // PWA install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      el.installPwaBtn.classList.remove('hidden');
    });
    el.installPwaBtn.onclick = async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      el.installPwaBtn.classList.add('hidden');
    };
  }

  async function purgeHiddenTracks() {
    try {
      const existing = await OneSongDB.getAllOfflineTracksMeta();
      for (const t of existing) {
        if (isHiddenTrack(t)) {
          await OneSongDB.deleteOfflineTrack(t.id);
        }
      }
      const last = await OneSongDB.getKV('lastTrack', null);
      if (isHiddenTrack(last)) {
        await OneSongDB.setKV('lastTrack', null);
      }
      const favs = (await OneSongDB.getKV('favorites', [])) || [];
      const cleanedFavs = favs.filter((t) => !isHiddenTrack(t));
      if (cleanedFavs.length !== favs.length) {
        await OneSongDB.setKV('favorites', cleanedFavs);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  /* ---------------- Boot ---------------- */
  async function init() {
    updateNetworkUI();
    renderLanguageChips();
    renderGenreChips();
    bindEvents();
    startVisualizer();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    await purgeHiddenTracks();
    await Promise.all([loadUserLocalData(), refreshOfflineLibrary()]);

    if (navigator.onLine) {
      await resolveAudiusHost();
      // Do NOT auto-play anything on startup — only play songs the user searches or clicks!
      await loadDiscoverTracks(false);
    } else {
      // Offline mode: stay stopped until the user searches or clicks a song!
      setView('offline');
    }

    el.heroTitle.textContent = 'Search & Play Any Song';
    el.heroSubtitle.textContent = 'Type any Telugu, Tamil, Hindi, or English song in the search bar above';

    // Start queue drawer collapsed on small screens
    if (window.innerWidth < 1180) {
      el.queueDrawer.classList.add('closed');
    }
  }

  init();
})();
