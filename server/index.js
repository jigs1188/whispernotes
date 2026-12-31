import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { createDatabase } from './db.js';
import {
  hashAuthVerifier,
  loadOwnerSetupKey,
  loadServerSecret,
  signSessionToken,
  verifyAuthVerifier,
  verifySessionToken,
} from './cryptoAuth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function normalizeUsername(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
}

function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, maxAttempts = 25 } = {}) {
  const attempts = new Map();
  return {
    isBlocked(key) {
      const now = Date.now();
      const entry = attempts.get(key);
      if (!entry) return false;
      if (now - entry.windowStart > windowMs) {
        attempts.delete(key);
        return false;
      }
      return entry.count >= maxAttempts;
    },
    recordFailure(key) {
      const now = Date.now();
      const entry = attempts.get(key);
      if (!entry || now - entry.windowStart > windowMs) {
        attempts.set(key, { count: 1, windowStart: now });
      } else {
        entry.count += 1;
      }
    },
    reset(key) {
      attempts.delete(key);
    },
  };
}

export function createAppServer({
  dataDir = path.join(__dirname, 'data'),
  dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'whispernote.db'),
  downloadsDir = path.join(__dirname, 'downloads'),
  clientDistDir = path.join(ROOT_DIR, 'client', 'dist'),
} = {}) {
  const db = createDatabase(dbPath);
  const serverSecret = loadServerSecret(dataDir);
  const ownerSetupKey = loadOwnerSetupKey(dataDir);
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 25 });

  const apkFilePath = path.join(downloadsDir, 'notes-app.apk');

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: (_origin, cb) => cb(null, true),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '6mb' }));

  const validateLiveSession = (session) => {
    if (!session) return null;
    if (session.role === 'owner') {
      const owner = db.getOwner();
      if (!owner || owner.username !== session.username) return null;
      if (owner.session_version !== session.sessionVersion) return null;
      return { ...session, record: owner };
    }
    const contact = db.getContact(session.username);
    if (!contact || contact.status !== 'active') return null;
    if (contact.session_version !== session.sessionVersion) return null;
    return { ...session, record: contact };
  };

  const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const verified = validateLiveSession(verifySessionToken(token, serverSecret));
    if (!verified) {
      return res.status(401).json({ error: 'Unauthorized or session revoked' });
    }
    req.session = verified;
    next();
  };

  const requireOwner = (req, res, next) => {
    requireAuth(req, res, () => {
      if (req.session.role !== 'owner') {
        return res.status(403).json({ error: 'Developer access required' });
      }
      next();
    });
  };

  const getApkInfo = () => {
    if (!fs.existsSync(apkFilePath)) {
      return { apkAvailable: false, apkSizeBytes: 0, apkFilename: 'Notes.apk' };
    }
    const stat = fs.statSync(apkFilePath);
    return {
      apkAvailable: stat.isFile() && stat.size > 0,
      apkSizeBytes: stat.size,
      apkFilename: 'Notes.apk',
    };
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'whispernote-hub', timestamp: Date.now() });
  });

  app.get('/api/system/status', (_req, res) => {
    res.json({
      ownerConfigured: Boolean(db.getOwner()),
      ...getApkInfo(),
    });
  });

  app.get('/api/app/info', (_req, res) => {
    res.json(getApkInfo());
  });

  app.get('/api/app/download', (_req, res) => {
    const info = getApkInfo();
    if (!info.apkAvailable) {
      return res.status(404).json({
        error: 'Android APK is not built/uploaded on this server yet. Use Add to Home Screen (PWA) or build the APK.',
      });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Notes.apk"');
    return res.sendFile(apkFilePath);
  });

  // One-time Owner/Developer bootstrap (permanently locked after first claim)
  app.post('/api/owner/setup', (req, res) => {
    const ip = req.ip || 'unknown';
    if (authLimiter.isBlocked(`setup:${ip}`)) {
      return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes.' });
    }

    if (db.getOwner()) {
      return res.status(409).json({ error: 'Owner account is already initialized.' });
    }

    const setupKey = String(req.body?.setupKey || '').trim();
    if (!timingSafeStringEqual(setupKey, ownerSetupKey)) {
      authLimiter.recordFailure(`setup:${ip}`);
      return res.status(403).json({ error: 'Invalid Owner Setup Key.' });
    }

    const username = normalizeUsername(req.body?.username);
    const displayName = String(req.body?.displayName || '').trim();
    const salt = String(req.body?.salt || '').trim();
    const authVerifier = String(req.body?.authVerifier || '').trim();

    if (!username || username.length < 2 || username.length > 32) {
      return res.status(400).json({ error: 'Developer username must be 2-32 characters.' });
    }
    if (!displayName) {
      return res.status(400).json({ error: 'Display name is required.' });
    }
    if (!salt || salt.length < 12 || !authVerifier || authVerifier.length < 32) {
      return res.status(400).json({ error: 'Invalid cryptographic parameters.' });
    }

    authLimiter.reset(`setup:${ip}`);
    const owner = db.createOwner({
      username,
      displayName,
      salt,
      authVerifierHash: hashAuthVerifier(authVerifier),
    });

    const token = signSessionToken(
      { username: owner.username, role: 'owner', sessionVersion: owner.session_version },
      serverSecret
    );

    return res.status(201).json({
      role: 'owner',
      username: owner.username,
      displayName: owner.display_name,
      salt: owner.salt,
      token,
      contacts: [],
      stats: db.getStats(),
    });
  });

  // Public salt lookup by username (rate-limited; uniform error for nonexistent/suspended)
  app.get('/api/auth/salt', (req, res) => {
    const username = normalizeUsername(req.query.username);
    const ip = req.ip || 'unknown';
    const rateKey = `salt:${ip}`;
    if (authLimiter.isBlocked(rateKey)) {
      return res.status(429).json({ error: 'Too many requests. Wait 15 minutes.' });
    }
    if (!username) {
      return res.status(400).json({ error: 'Username is required.' });
    }

    const owner = db.getOwner();
    if (owner && owner.username === username) {
      return res.json({ username: owner.username, role: 'owner', salt: owner.salt });
    }

    const contact = db.getContact(username);
    if (contact && contact.status === 'active') {
      return res.json({ username: contact.username, role: 'contact', salt: contact.salt });
    }

    authLimiter.recordFailure(rateKey);
    return res.status(401).json({ error: 'Account unavailable or credentials incorrect.' });
  });

  // Authenticate either the Owner or an active provisioned Contact
  app.post('/api/auth/login', (req, res) => {
    const username = normalizeUsername(req.body?.username);
    const authVerifier = String(req.body?.authVerifier || '');
    const ip = req.ip || 'unknown';
    const rateKey = `login:${ip}:${username}`;

    if (authLimiter.isBlocked(rateKey)) {
      return res.status(429).json({ error: 'Too many failed attempts. Wait 15 minutes.' });
    }

    const owner = db.getOwner();
    if (owner && owner.username === username) {
      if (!verifyAuthVerifier(authVerifier, owner.auth_verifier_hash)) {
        authLimiter.recordFailure(rateKey);
        return res.status(401).json({ error: 'Account unavailable or credentials incorrect.' });
      }
      authLimiter.reset(rateKey);
      const token = signSessionToken(
        { username: owner.username, role: 'owner', sessionVersion: owner.session_version },
        serverSecret
      );
      return res.json({
        role: 'owner',
        username: owner.username,
        displayName: owner.display_name,
        salt: owner.salt,
        token,
        contacts: db.listContactsWithStats(),
        stats: db.getStats(),
      });
    }

    const contact = db.getContact(username);
    if (!contact || contact.status !== 'active') {
      authLimiter.recordFailure(rateKey);
      return res.status(401).json({ error: 'Account unavailable or credentials incorrect.' });
    }

    if (!verifyAuthVerifier(authVerifier, contact.auth_verifier_hash)) {
      authLimiter.recordFailure(rateKey);
      return res.status(401).json({ error: 'Account unavailable or credentials incorrect.' });
    }

    authLimiter.reset(rateKey);
    db.touchContactSeen(contact.username);
    const token = signSessionToken(
      { username: contact.username, role: 'contact', sessionVersion: contact.session_version },
      serverSecret
    );

    return res.json({
      role: 'contact',
      username: contact.username,
      displayName: contact.display_name,
      ownerDisplayName: owner?.display_name || 'Owner',
      salt: contact.salt,
      wrappedKeyContact: contact.wrapped_key_contact,
      wrappedKeyContactIv: contact.wrapped_key_contact_iv,
      token,
    });
  });

  // ---------------- Developer / Owner Admin Routes ----------------

  app.get('/api/admin/overview', requireOwner, (_req, res) => {
    res.json({
      stats: db.getStats(),
      contacts: db.listContactsWithStats(),
      ...getApkInfo(),
    });
  });

  app.post('/api/admin/contacts', requireOwner, (req, res) => {
    const username = normalizeUsername(req.body?.username);
    const displayName = String(req.body?.displayName || '').trim();
    const salt = String(req.body?.salt || '').trim();
    const authVerifier = String(req.body?.authVerifier || '').trim();
    const wrappedKeyContact = String(req.body?.wrappedKeyContact || '').trim();
    const wrappedKeyContactIv = String(req.body?.wrappedKeyContactIv || '').trim();
    const wrappedKeyDev = String(req.body?.wrappedKeyDev || '').trim();
    const wrappedKeyDevIv = String(req.body?.wrappedKeyDevIv || '').trim();

    if (!username || username.length < 2 || username.length > 32) {
      return res.status(400).json({ error: 'Username must be 2-32 characters (a-z, 0-9, ., _, -).' });
    }
    if (username === req.session.username) {
      return res.status(400).json({ error: 'Username cannot match your developer ID.' });
    }
    if (!displayName) {
      return res.status(400).json({ error: 'Display name is required.' });
    }
    if (
      !salt ||
      !authVerifier ||
      !wrappedKeyContact ||
      !wrappedKeyContactIv ||
      !wrappedKeyDev ||
      !wrappedKeyDevIv
    ) {
      return res.status(400).json({ error: 'Missing encrypted key wrapping fields.' });
    }
    if (db.getContact(username)) {
      return res.status(409).json({ error: `Username "${username}" already exists.` });
    }

    db.createContact({
      username,
      displayName,
      salt,
      authVerifierHash: hashAuthVerifier(authVerifier),
      wrappedKeyContact,
      wrappedKeyContactIv,
      wrappedKeyDev,
      wrappedKeyDevIv,
    });

    const created = db.listContactsWithStats().find((c) => c.username === username);
    return res.status(201).json({ contact: created, stats: db.getStats() });
  });

  app.post('/api/admin/contacts/:username/reset-password', requireOwner, (req, res) => {
    const username = normalizeUsername(req.params.username);
    const salt = String(req.body?.salt || '').trim();
    const authVerifier = String(req.body?.authVerifier || '').trim();
    const wrappedKeyContact = String(req.body?.wrappedKeyContact || '').trim();
    const wrappedKeyContactIv = String(req.body?.wrappedKeyContactIv || '').trim();

    if (!salt || !authVerifier || !wrappedKeyContact || !wrappedKeyContactIv) {
      return res.status(400).json({ error: 'Missing re-wrapped key parameters.' });
    }
    const ok = db.resetContactPassword(username, {
      salt,
      authVerifierHash: hashAuthVerifier(authVerifier),
      wrappedKeyContact,
      wrappedKeyContactIv,
    });
    if (!ok) {
      return res.status(404).json({ error: 'Contact not found.' });
    }

    disconnectContactSockets(username, 'password_reset');
    return res.json({ ok: true, contacts: db.listContactsWithStats() });
  });

  app.patch('/api/admin/contacts/:username', requireOwner, (req, res) => {
    const username = normalizeUsername(req.params.username);
    const contact = db.getContact(username);
    if (!contact) return res.status(404).json({ error: 'Contact not found.' });

    if (req.body?.status === 'active' || req.body?.status === 'suspended') {
      db.setContactStatus(username, req.body.status);
      if (req.body.status === 'suspended') {
        disconnectContactSockets(username, 'suspended');
      }
    }
    if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
      db.setContactDisplayName(username, req.body.displayName.trim());
    }

    return res.json({
      contacts: db.listContactsWithStats(),
      stats: db.getStats(),
    });
  });

  app.delete('/api/admin/contacts/:username/messages', requireOwner, (req, res) => {
    const username = normalizeUsername(req.params.username);
    if (!db.getContact(username)) return res.status(404).json({ error: 'Contact not found.' });
    db.clearThread(username);
    io.to(`thread:${username}`).emit('thread:cleared', { contactUsername: username });
    io.to('owner:hub').emit('thread:cleared', { contactUsername: username });
    return res.json({ ok: true, contacts: db.listContactsWithStats(), stats: db.getStats() });
  });

  app.delete('/api/admin/contacts/:username', requireOwner, (req, res) => {
    const username = normalizeUsername(req.params.username);
    const deleted = db.deleteContact(username);
    if (!deleted) return res.status(404).json({ error: 'Contact not found.' });
    disconnectContactSockets(username, 'deleted');
    return res.json({
      ok: true,
      contacts: db.listContactsWithStats(),
      stats: db.getStats(),
    });
  });

  // ---------------- Messaging & History Sync Routes ----------------

  app.get('/api/threads/:contactUsername/messages', requireAuth, (req, res) => {
    const contactUsername = normalizeUsername(req.params.contactUsername);
    if (req.session.role === 'contact' && req.session.username !== contactUsername) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!db.getContact(contactUsername)) {
      return res.status(404).json({ error: 'Thread not found' });
    }
    const since = Number(req.query.since || 0);
    const limit = Math.min(Number(req.query.limit || 250), 500);
    const messages = db.listMessages(
      contactUsername,
      Number.isFinite(since) ? since : 0,
      limit
    );
    return res.json({ messages });
  });

  app.post('/api/threads/:contactUsername/messages', requireAuth, (req, res) => {
    const contactUsername = normalizeUsername(req.params.contactUsername);
    if (req.session.role === 'contact' && req.session.username !== contactUsername) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const contact = db.getContact(contactUsername);
    if (!contact || contact.status !== 'active') {
      return res.status(403).json({ error: 'Thread unavailable' });
    }
    const { id, ciphertext, iv, msgType = 'text', createdAt } = req.body || {};
    if (!id || !ciphertext || !iv) {
      return res.status(400).json({ error: 'Missing encrypted payload fields' });
    }
    const saved = db.saveMessage({
      id: String(id),
      contactUsername,
      senderRole: req.session.role,
      ciphertext: String(ciphertext),
      iv: String(iv),
      msgType: String(msgType),
      createdAt: Number(createdAt) || Date.now(),
    });
    io.to(`thread:${contactUsername}`).emit('msg:new', saved);
    io.to('owner:hub').emit('msg:new', saved);
    return res.status(201).json({ message: saved });
  });

  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // ---------------- Socket.IO Hub-and-Spoke Sync + WebRTC ----------------

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: (_o, cb) => cb(null, true), credentials: true },
    maxHttpBufferSize: 6 * 1024 * 1024,
  });

  const ownerSockets = new Set();
  const contactSockets = new Map(); // username -> Set<socketId>

  function disconnectContactSockets(username, reason = 'revoked') {
    const set = contactSockets.get(username);
    if (!set) return;
    for (const sid of set) {
      const sock = io.sockets.sockets.get(sid);
      if (sock) {
        sock.emit('session:revoked', { reason });
        sock.disconnect(true);
      }
    }
    contactSockets.delete(username);
    broadcastPresence();
  }

  function broadcastPresence() {
    const ownerOnline = ownerSockets.size > 0;
    const onlineUsernames = Array.from(contactSockets.keys());
    io.to('owner:hub').emit('presence:contacts', { onlineUsernames, ownerOnline });
    for (const username of onlineUsernames) {
      io.to(`thread:${username}`).emit('presence:owner', { ownerOnline });
    }
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    const verified = validateLiveSession(verifySessionToken(token, serverSecret));
    if (!verified) {
      return next(new Error('Unauthorized'));
    }
    socket.session = { username: verified.username, role: verified.role };
    next();
  });

  io.on('connection', (socket) => {
    const { username, role } = socket.session;

    if (role === 'owner') {
      socket.join('owner:hub');
      ownerSockets.add(socket.id);
    } else {
      socket.join(`thread:${username}`);
      db.touchContactSeen(username);
      if (!contactSockets.has(username)) contactSockets.set(username, new Set());
      contactSockets.get(username).add(socket.id);
    }
    broadcastPresence();

    socket.on('msg:send', (payload, ack) => {
      try {
        const targetContact =
          role === 'owner' ? normalizeUsername(payload?.contactUsername) : username;
        if (!targetContact) {
          return ack?.({ ok: false, error: 'Missing target contact' });
        }
        const contact = db.getContact(targetContact);
        if (!contact || (role === 'contact' && contact.status !== 'active')) {
          return ack?.({ ok: false, error: 'Thread unavailable' });
        }

        const { id, ciphertext, iv, msgType = 'text', createdAt } = payload || {};
        if (!id || !ciphertext || !iv) {
          return ack?.({ ok: false, error: 'Invalid encrypted payload' });
        }

        const saved = db.saveMessage({
          id: String(id),
          contactUsername: targetContact,
          senderRole: role,
          ciphertext: String(ciphertext),
          iv: String(iv),
          msgType: String(msgType),
          createdAt: Number(createdAt) || Date.now(),
        });

        io.to(`thread:${targetContact}`).emit('msg:new', saved);
        io.to('owner:hub').emit('msg:new', saved);
        ack?.({ ok: true, message: saved });
      } catch (err) {
        ack?.({ ok: false, error: err.message });
      }
    });

    socket.on('msg:read', ({ contactUsername, upToTimestamp } = {}) => {
      const targetContact = role === 'owner' ? normalizeUsername(contactUsername) : username;
      if (!targetContact) return;
      const ts = Number(upToTimestamp) || Date.now();
      const { readAt, changes } = db.markRead(targetContact, role, ts);
      if (changes > 0) {
        const evt = {
          contactUsername: targetContact,
          readerRole: role,
          upToTimestamp: ts,
          readAt,
        };
        io.to(`thread:${targetContact}`).emit('msg:read_ack', evt);
        io.to('owner:hub').emit('msg:read_ack', evt);
      }
    });

    socket.on('msg:delete', ({ contactUsername, messageId } = {}, ack) => {
      const targetContact = role === 'owner' ? normalizeUsername(contactUsername) : username;
      if (!targetContact || !messageId) return ack?.({ ok: false });
      const deleted = db.deleteMessage(targetContact, String(messageId));
      if (deleted) {
        const evt = { contactUsername: targetContact, messageId: String(messageId) };
        io.to(`thread:${targetContact}`).emit('msg:deleted', evt);
        io.to('owner:hub').emit('msg:deleted', evt);
      }
      ack?.({ ok: deleted });
    });

    socket.on('typing', ({ contactUsername, isTyping } = {}) => {
      const targetContact = role === 'owner' ? normalizeUsername(contactUsername) : username;
      if (!targetContact) return;
      const evt = {
        contactUsername: targetContact,
        senderRole: role,
        isTyping: Boolean(isTyping),
      };
      if (role === 'owner') {
        io.to(`thread:${targetContact}`).emit('typing', evt);
      } else {
        io.to('owner:hub').emit('typing', evt);
      }
    });

    for (const signalEvent of ['call:offer', 'call:answer', 'call:ice', 'call:reject', 'call:end']) {
      socket.on(signalEvent, (data = {}) => {
        if (role === 'contact') {
          io.to('owner:hub').emit(signalEvent, {
            ...data,
            contactUsername: username,
            fromRole: 'contact',
          });
        } else {
          const targetContact = normalizeUsername(data.contactUsername);
          if (!targetContact) return;
          io.to(`thread:${targetContact}`).emit(signalEvent, {
            ...data,
            contactUsername: targetContact,
            fromRole: 'owner',
          });
        }
      });
    }

    socket.on('disconnect', () => {
      if (role === 'owner') {
        ownerSockets.delete(socket.id);
      } else {
        const set = contactSockets.get(username);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) contactSockets.delete(username);
        }
      }
      broadcastPresence();
    });
  });

  return { app, server, io, db, ownerSetupKey };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const PORT = Number(process.env.PORT || 4000);
  const HOST = process.env.HOST || '0.0.0.0';
  const { server, ownerSetupKey, db } = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`WhisperNote hub listening on http://${HOST}:${PORT}`);
    if (!db.getOwner()) {
      console.log(`Owner Setup Key (one-time claim): ${ownerSetupKey}`);
    }
  });
}
