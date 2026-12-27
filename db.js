/* OneSong IndexedDB storage layer: offline audio blobs, local files, playlists & state.
 * Zero login, zero backend, 100% browser-local persistence.
 */
(function (global) {
  const DB_NAME = 'OneSongDB';
  const DB_VERSION = 1;
  const STORES = {
    TRACKS: 'offlineTracks',
    PLAYLISTS: 'playlists',
    KV: 'kv',
  };

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORES.TRACKS)) {
          const store = db.createObjectStore(STORES.TRACKS, { keyPath: 'id' });
          store.createIndex('savedAt', 'savedAt', { unique: false });
          store.createIndex('source', 'source', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.PLAYLISTS)) {
          db.createObjectStore(STORES.PLAYLISTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.KV)) {
          db.createObjectStore(STORES.KV, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(storeName, mode, fn) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const transaction = db.transaction(storeName, mode);
          const store = transaction.objectStore(storeName);
          let result;
          try {
            result = fn(store);
          } catch (err) {
            reject(err);
            return;
          }
          transaction.oncomplete = () => resolve(result && result.result !== undefined ? result.result : result);
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
        })
    );
  }

  const OneSongDB = {
    async saveOfflineTrack(record) {
      // record: { id, title, artist, genre, duration, source, artworkUrl, artworkBlob, streamUrl, audioBlob, size, savedAt, isLocal }
      const entry = {
        ...record,
        size: record.audioBlob ? record.audioBlob.size : (record.size || 0),
        savedAt: record.savedAt || Date.now(),
      };
      await tx(STORES.TRACKS, 'readwrite', (s) => s.put(entry));
      return entry;
    },

    async getOfflineTrack(id) {
      return tx(STORES.TRACKS, 'readonly', (s) => s.get(id));
    },

    async getAllOfflineTracksMeta() {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORES.TRACKS, 'readonly');
        const store = transaction.objectStore(STORES.TRACKS);
        const list = [];
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            const val = cursor.value;
            list.push({
              id: val.id,
              title: val.title,
              artist: val.artist,
              genre: val.genre || 'Music',
              duration: val.duration || 0,
              source: val.source || 'offline',
              artworkUrl: val.artworkUrl || '',
              hasArtworkBlob: !!val.artworkBlob,
              streamUrl: val.streamUrl || '',
              size: val.size || 0,
              savedAt: val.savedAt || 0,
              isLocal: !!val.isLocal,
              offline: true,
            });
            cursor.continue();
          } else {
            list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
            resolve(list);
          }
        };
        req.onerror = () => reject(req.error);
      });
    },

    async deleteOfflineTrack(id) {
      return tx(STORES.TRACKS, 'readwrite', (s) => s.delete(id));
    },

    async clearCachedRemoteTracks() {
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORES.TRACKS, 'readwrite');
        const store = transaction.objectStore(STORES.TRACKS);
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (!cursor.value.isLocal) {
              cursor.delete();
            }
            cursor.continue();
          } else {
            resolve();
          }
        };
        req.onerror = () => reject(req.error);
      });
    },

    async getStorageStats() {
      const items = await this.getAllOfflineTracksMeta();
      let bytes = 0;
      let localCount = 0;
      let cachedCount = 0;
      for (const item of items) {
        bytes += item.size || 0;
        if (item.isLocal) localCount++;
        else cachedCount++;
      }
      return { totalCount: items.length, localCount, cachedCount, bytes };
    },

    async savePlaylist(playlist) {
      await tx(STORES.PLAYLISTS, 'readwrite', (s) => s.put(playlist));
      return playlist;
    },

    async getAllPlaylists() {
      const list = await tx(STORES.PLAYLISTS, 'readonly', (s) => s.getAll());
      return (list || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    },

    async deletePlaylist(id) {
      return tx(STORES.PLAYLISTS, 'readwrite', (s) => s.delete(id));
    },

    async getKV(key, fallback = null) {
      const row = await tx(STORES.KV, 'readonly', (s) => s.get(key));
      return row ? row.value : fallback;
    },

    async setKV(key, value) {
      return tx(STORES.KV, 'readwrite', (s) => s.put({ key, value }));
    },
  };

  global.OneSongDB = OneSongDB;
})(window);
