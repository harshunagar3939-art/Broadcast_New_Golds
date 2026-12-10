const path = require('path');
const fs = require('fs');
const os = require('os');
const pino = require('pino');
const qrcode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
} = require('@whiskeysockets/baileys');

const AUTH_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'goldsgym-wa-auth')
  : path.join(__dirname, '../data/wa_auth');
const waLogger = pino({ level: 'silent' });

let sock = null;
let qrCodeData = null;
let connectionStatus = 'disconnected'; // 'disconnected' | 'connecting' | 'qr' | 'connected'
let connectedUser = null;
let isConnecting = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let cachedWaVersion = null;
let cachedWaVersionAt = 0;

// Bounded in-memory TTL cache for uploaded WhatsApp media so broadcasts upload once per file
function createTTLCache(maxEntries = 50, ttlMs = 15 * 60 * 1000) {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      if (store.size >= maxEntries && !store.has(key)) {
        const oldestKey = store.keys().next().value;
        store.delete(oldestKey);
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    del(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

const mediaCache = createTTLCache(50, 15 * 60 * 1000);
const sentMessagesCache = createTTLCache(500, 30 * 60 * 1000);

function hasSavedSession() {
  try {
    return fs.existsSync(AUTH_DIR) && fs.readdirSync(AUTH_DIR).length > 0;
  } catch {
    return false;
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function cleanupSocket(targetSock, closeWs = false) {
  if (!targetSock) return;
  try {
    targetSock.ev?.removeAllListeners('creds.update');
    targetSock.ev?.removeAllListeners('connection.update');
    if (closeWs) {
      targetSock.ws?.close();
    }
  } catch {}
}

async function getSafeWaVersion() {
  const SIX_HOURS = 6 * 60 * 60 * 1000;
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < SIX_HOURS) {
    return cachedWaVersion;
  }
  try {
    const res = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('version fetch timeout')), 4000)),
    ]);
    if (res && Array.isArray(res.version)) {
      cachedWaVersion = res.version;
      cachedWaVersionAt = Date.now();
      return cachedWaVersion;
    }
  } catch {
    // Fallback to Baileys' built-in default version if offline/slow
  }
  return undefined;
}

function ensureAuthDir() {
  if (!fs.existsSync(AUTH_DIR)) {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  }
}

function clearAuthDir() {
  try {
    if (fs.existsSync(AUTH_DIR)) {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    }
  } catch (err) {
    console.error('Failed to clear wa_auth directory:', err.message);
  }
}

function getWhatsAppStatus() {
  return {
    status: connectionStatus,
    qr: qrCodeData,
    user: connectedUser,
  };
}

async function connectWhatsApp() {
  if (connectionStatus === 'connected' && sock) {
    return getWhatsAppStatus();
  }
  if (isConnecting) {
    return getWhatsAppStatus();
  }

  clearReconnectTimer();
  isConnecting = true;
  connectionStatus = 'connecting';
  ensureAuthDir();

  try {
    if (sock) {
      cleanupSocket(sock, true);
      sock = null;
    }

    const [{ state, saveCreds }, version] = await Promise.all([
      useMultiFileAuthState(AUTH_DIR),
      getSafeWaVersion(),
    ]);

    const currentSock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger),
      },
      printQRInTerminal: false,
      logger: waLogger,
      browser: Browsers.ubuntu('Chrome'),
      connectTimeoutMs: 45000,
      keepAliveIntervalMs: 20000,
      defaultQueryTimeoutMs: 60000,
      retryRequestDelayMs: 300,
      maxMsgRetryCount: 3,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      mediaCache,
      getMessage: async (key) => sentMessagesCache.get(key?.id),
    });

    sock = currentSock;
    currentSock.ev.on('creds.update', saveCreds);

    currentSock.ev.on('connection.update', async (update) => {
      // Ignore stale events from replaced sockets
      if (sock !== currentSock) return;

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          qrCodeData = await qrcode.toDataURL(qr, { margin: 2, scale: 6 });
          connectionStatus = 'qr';
        } catch (e) {
          console.error('Failed to generate QR data URL:', e.message);
        }
      }

      if (connection === 'close') {
        isConnecting = false;
        const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode;
        const reasonMsg = lastDisconnect?.error?.message || 'unknown';
        const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;
        const isPermanentLogout =
          statusCode === DisconnectReason.loggedOut ||
          statusCode === 401 ||
          statusCode === DisconnectReason.forbidden ||
          statusCode === 403 ||
          statusCode === DisconnectReason.badSession ||
          statusCode === 500 ||
          statusCode === DisconnectReason.multideviceMismatch ||
          statusCode === 411;
        const isReplaced = statusCode === DisconnectReason.connectionReplaced || statusCode === 440;

        console.log(
          `[WhatsApp] Disconnected. Status code: ${statusCode}, Reason: ${reasonMsg}, PermanentLogout: ${isPermanentLogout}`
        );

        cleanupSocket(currentSock);
        sock = null;
        qrCodeData = null;

        if (isPermanentLogout) {
          connectionStatus = 'disconnected';
          connectedUser = null;
          reconnectAttempts = 0;
          mediaCache.clear();
          clearAuthDir();
          return;
        }

        if (isReplaced) {
          connectionStatus = 'disconnected';
          connectedUser = null;
          reconnectAttempts = 0;
          console.warn('[WhatsApp] Session replaced by another connection (440). Reconnect manually if needed.');
          return;
        }

        if (hasSavedSession()) {
          // Keep status as 'connecting' during transient/515 reconnects so broadcasts wait instead of failing
          connectionStatus = 'connecting';
          const delay = isRestartRequired
            ? 150
            : Math.min(1500 * Math.pow(1.5, reconnectAttempts), 10000);
          reconnectAttempts += 1;

          clearReconnectTimer();
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (hasSavedSession() && connectionStatus !== 'connected') {
              connectWhatsApp().catch((e) =>
                console.error('[WhatsApp] Reconnect error:', e.message)
              );
            }
          }, delay);
        } else {
          connectionStatus = 'disconnected';
          connectedUser = null;
        }
      } else if (connection === 'open') {
        isConnecting = false;
        reconnectAttempts = 0;
        connectionStatus = 'connected';
        qrCodeData = null;

        const rawJid = currentSock.user?.id || '';
        const phone = rawJid.split(':')[0] || rawJid.split('@')[0];
        connectedUser = {
          id: rawJid,
          phone: phone,
          name: currentSock.user?.name || 'Admin',
        };
        console.log(`[WhatsApp] Connected as +${phone}`);
      }
    });
  } catch (err) {
    isConnecting = false;
    connectionStatus = 'disconnected';
    qrCodeData = null;
    console.error('Error in connectWhatsApp:', err.message);
    throw err;
  }

  return getWhatsAppStatus();
}

async function disconnectWhatsApp() {
  clearReconnectTimer();
  isConnecting = false;
  reconnectAttempts = 0;
  const oldSock = sock;
  sock = null;
  if (oldSock) {
    try {
      await oldSock.logout();
    } catch {
      try {
        oldSock.end();
      } catch {}
    }
    cleanupSocket(oldSock);
  }
  mediaCache.clear();
  sentMessagesCache.clear();
  clearAuthDir();
  connectionStatus = 'disconnected';
  qrCodeData = null;
  connectedUser = null;
  return getWhatsAppStatus();
}

async function sendWhatsAppMessage(phone, text, media = null) {
  if (!sock || connectionStatus !== 'connected') {
    throw new Error('WhatsApp is not connected. Please connect WhatsApp from the top bar.');
  }

  let clean = String(phone).replace(/\D/g, '');
  if (!clean) throw new Error('Invalid phone number: ' + phone);
  const jid = `${clean}@s.whatsapp.net`;

  let payload;
  if (media && (media.path || media.buffer)) {
    // Prefer { url: path } so Baileys' mediaCache uploads once and reuses across the broadcast
    let mediaSource;
    if (media.path) {
      if (!fs.existsSync(media.path)) {
        throw new Error(`Media file not found on server: ${media.path}`);
      }
      mediaSource = { url: media.path };
    } else {
      mediaSource = media.buffer;
    }

    if (media.type === 'video') {
      payload = {
        video: mediaSource,
        caption: text || '',
        mimetype: media.mimetype || 'video/mp4',
      };
    } else {
      payload = {
        image: mediaSource,
        caption: text || '',
        mimetype: media.mimetype || 'image/jpeg',
      };
    }
  } else {
    payload = { text: text || '' };
  }

  const sentMsg = await sock.sendMessage(jid, payload);
  if (sentMsg?.key?.id && sentMsg?.message) {
    sentMessagesCache.set(sentMsg.key.id, sentMsg.message);
  }
}

async function waitForWhatsAppConnection(maxTimeoutMs = 30000) {
  if (connectionStatus === 'connected' && sock) return true;

  if (connectionStatus === 'disconnected' && hasSavedSession()) {
    connectWhatsApp().catch(() => {});
  }

  const start = Date.now();
  while (Date.now() - start < maxTimeoutMs) {
    if (connectionStatus === 'connected' && sock) {
      return true;
    }
    if (connectionStatus === 'qr') {
      return false;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return connectionStatus === 'connected' && !!sock;
}

// Auto-initialize on startup if previous saved session exists
function autoInitWhatsApp() {
  if (hasSavedSession()) {
    connectWhatsApp().catch((e) => console.log('Auto-connect WhatsApp failed:', e.message));
  }
}

module.exports = {
  getWhatsAppStatus,
  connectWhatsApp,
  disconnectWhatsApp,
  sendWhatsAppMessage,
  waitForWhatsAppConnection,
  autoInitWhatsApp,
};
