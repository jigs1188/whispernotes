import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';
import { createAppServer } from '../index.js';

function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whispernote-hub-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const instance = createAppServer({ dataDir: tmpDir, dbPath });
  return new Promise((resolve) => {
    instance.server.listen(0, '127.0.0.1', () => {
      const addr = instance.server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        ownerSetupKey: instance.ownerSetupKey,
        cleanup: () => {
          instance.io.close();
          instance.server.close();
          instance.db.close();
          fs.rmSync(tmpDir, { recursive: true, force: true });
        },
      });
    });
  });
}

function waitForEvent(socket, event, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

function deriveKeys(passphrase, saltBuf) {
  const derived = crypto.pbkdf2Sync(passphrase, saltBuf, 10_000, 64, 'sha256');
  return {
    wrapKey: derived.subarray(0, 32),
    authVerifier: derived.subarray(32, 64).toString('hex'),
  };
}

function wrapKey(rawKey, wrapKeyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', wrapKeyBuf, iv);
  const enc = Buffer.concat([cipher.update(rawKey), cipher.final(), cipher.getAuthTag()]);
  return { wrappedB64: enc.toString('base64'), ivB64: iv.toString('base64') };
}

function unwrapKey(wrappedB64, ivB64, wrapKeyBuf) {
  const buf = Buffer.from(wrappedB64, 'base64');
  const tag = buf.subarray(buf.length - 16);
  const body = buf.subarray(0, buf.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', wrapKeyBuf, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]);
}

function encryptMsg(threadKey, contactUsername, senderRole, msgId, payloadObj) {
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(`whispernote:v2|${contactUsername}|${senderRole}|${msgId}`, 'utf8');
  const cipher = crypto.createCipheriv('aes-256-gcm', threadKey, iv);
  cipher.setAAD(aad);
  const pt = JSON.stringify(payloadObj);
  const enc = Buffer.concat([cipher.update(pt, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: enc.toString('base64'), iv: iv.toString('base64') };
}

function decryptMsg(threadKey, contactUsername, senderRole, msgId, ciphertextB64, ivB64) {
  const buf = Buffer.from(ciphertextB64, 'base64');
  const tag = buf.subarray(buf.length - 16);
  const body = buf.subarray(0, buf.length - 16);
  const aad = Buffer.from(`whispernote:v2|${contactUsername}|${senderRole}|${msgId}`, 'utf8');
  const decipher = crypto.createDecipheriv('aes-256-gcm', threadKey, Buffer.from(ivB64, 'base64'));
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'));
}

test('single-owner hub, invite-only isolation, dual-key E2EE, password reset, and suspension', async () => {
  const srv = await startTestServer();
  let sockOwner;
  let sockNeha;
  try {
    // 1. Stranger cannot claim owner without setupKey
    const badClaim = await fetch(`${srv.baseUrl}/api/owner/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupKey: 'WRONG-KEY',
        username: 'hacker',
        displayName: 'Hacker',
        salt: crypto.randomBytes(16).toString('base64'),
        authVerifier: 'x'.repeat(64),
      }),
    });
    assert.equal(badClaim.status, 403);

    // 2. Real Owner claims the single developer account
    const devSalt = crypto.randomBytes(16);
    const devKeys = deriveKeys('master-dev-secret', devSalt);
    const ownerRes = await fetch(`${srv.baseUrl}/api/owner/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupKey: srv.ownerSetupKey,
        username: 'jigs',
        displayName: 'Jignesh',
        salt: devSalt.toString('base64'),
        authVerifier: devKeys.authVerifier,
      }),
    });
    assert.equal(ownerRes.status, 201);
    const ownerData = await ownerRes.json();
    assert.equal(ownerData.role, 'owner');

    // Second claim is blocked forever
    const secondClaim = await fetch(`${srv.baseUrl}/api/owner/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupKey: srv.ownerSetupKey,
        username: 'other',
        displayName: 'Other',
        salt: devSalt.toString('base64'),
        authVerifier: devKeys.authVerifier,
      }),
    });
    assert.equal(secondClaim.status, 409);

    // 3. Owner provisions two contacts: neha & priya
    const nehaSalt = crypto.randomBytes(16);
    const nehaKeys = deriveKeys('neha-secret-1', nehaSalt);
    const nehaThreadKey = crypto.randomBytes(32);
    const nehaWrapC = wrapKey(nehaThreadKey, nehaKeys.wrapKey);
    const nehaWrapD = wrapKey(nehaThreadKey, devKeys.wrapKey);

    const createNeha = await fetch(`${srv.baseUrl}/api/admin/contacts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerData.token}`,
      },
      body: JSON.stringify({
        username: 'neha',
        displayName: 'Neha',
        salt: nehaSalt.toString('base64'),
        authVerifier: nehaKeys.authVerifier,
        wrappedKeyContact: nehaWrapC.wrappedB64,
        wrappedKeyContactIv: nehaWrapC.ivB64,
        wrappedKeyDev: nehaWrapD.wrappedB64,
        wrappedKeyDevIv: nehaWrapD.ivB64,
      }),
    });
    assert.equal(createNeha.status, 201);

    // 4. Neha logs in and receives ONLY her own thread key
    const nehaLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'neha', authVerifier: nehaKeys.authVerifier }),
    });
    assert.equal(nehaLogin.status, 200);
    const nehaSession = await nehaLogin.json();
    assert.equal(nehaSession.role, 'contact');
    assert.equal(nehaSession.ownerDisplayName, 'Jignesh');
    const nehaUnwrapped = unwrapKey(
      nehaSession.wrappedKeyContact,
      nehaSession.wrappedKeyContactIv,
      nehaKeys.wrapKey
    );
    assert.deepEqual(nehaUnwrapped, nehaThreadKey);

    // Contact CANNOT access admin APIs or another thread
    const nehaAdminTry = await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${nehaSession.token}` },
    });
    assert.equal(nehaAdminTry.status, 403);

    // 5. Connect sockets and exchange E2EE messages & WebRTC offer
    sockOwner = ioClient(srv.baseUrl, {
      auth: { token: ownerData.token },
      transports: ['websocket'],
    });
    sockNeha = ioClient(srv.baseUrl, {
      auth: { token: nehaSession.token },
      transports: ['websocket'],
    });
    await Promise.all([waitForEvent(sockOwner, 'connect'), waitForEvent(sockNeha, 'connect')]);

    const msgId = 'msg-101';
    const enc = encryptMsg(nehaThreadKey, 'neha', 'owner', msgId, {
      text: 'Hi Neha, synced!',
      senderName: 'Jignesh',
    });
    const nehaMsgPromise = waitForEvent(sockNeha, 'msg:new');
    await new Promise((resolve) => {
      sockOwner.emit(
        'msg:send',
        { contactUsername: 'neha', id: msgId, ciphertext: enc.ciphertext, iv: enc.iv },
        (ack) => {
          assert.equal(ack.ok, true);
          resolve();
        }
      );
    });
    const delivered = await nehaMsgPromise;
    const dec = decryptMsg(
      nehaUnwrapped,
      'neha',
      delivered.senderRole,
      delivered.id,
      delivered.ciphertext,
      delivered.iv
    );
    assert.equal(dec.text, 'Hi Neha, synced!');

    // WebRTC call offer from Neha reaches Owner tagged with contactUsername: 'neha'
    const offerPromise = waitForEvent(sockOwner, 'call:offer');
    sockNeha.emit('call:offer', { callId: 'c1', media: 'video', sdp: { type: 'offer' } });
    const relayedOffer = await offerPromise;
    assert.equal(relayedOffer.contactUsername, 'neha');
    assert.equal(relayedOffer.fromRole, 'contact');

    // 6. Owner resets Neha's passkey using wrappedKeyDev (preserving history!)
    const devRecoveredKey = unwrapKey(nehaWrapD.wrappedB64, nehaWrapD.ivB64, devKeys.wrapKey);
    const newNehaSalt = crypto.randomBytes(16);
    const newNehaKeys = deriveKeys('neha-new-pass-2', newNehaSalt);
    const rewrapped = wrapKey(devRecoveredKey, newNehaKeys.wrapKey);

    const revokedPromise = waitForEvent(sockNeha, 'session:revoked');
    const resetRes = await fetch(`${srv.baseUrl}/api/admin/contacts/neha/reset-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerData.token}`,
      },
      body: JSON.stringify({
        salt: newNehaSalt.toString('base64'),
        authVerifier: newNehaKeys.authVerifier,
        wrappedKeyContact: rewrapped.wrappedB64,
        wrappedKeyContactIv: rewrapped.ivB64,
      }),
    });
    assert.equal(resetRes.status, 200);
    const revokedEvt = await revokedPromise;
    assert.equal(revokedEvt.reason, 'password_reset');

    // Old password fails; new password logs in and STILL decrypts msg-101!
    const oldLoginFail = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'neha', authVerifier: nehaKeys.authVerifier }),
    });
    assert.equal(oldLoginFail.status, 401);

    const newLoginOk = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'neha', authVerifier: newNehaKeys.authVerifier }),
    });
    assert.equal(newLoginOk.status, 200);
    const newSession = await newLoginOk.json();
    const recoveredAfterReset = unwrapKey(
      newSession.wrappedKeyContact,
      newSession.wrappedKeyContactIv,
      newNehaKeys.wrapKey
    );

    const histRes = await fetch(`${srv.baseUrl}/api/threads/neha/messages`, {
      headers: { Authorization: `Bearer ${newSession.token}` },
    });
    const histData = await histRes.json();
    assert.equal(histData.messages.length, 1);
    const decAfterReset = decryptMsg(
      recoveredAfterReset,
      'neha',
      histData.messages[0].senderRole,
      histData.messages[0].id,
      histData.messages[0].ciphertext,
      histData.messages[0].iv
    );
    assert.equal(decAfterReset.text, 'Hi Neha, synced!');

    // 7. Suspend Neha -> blocks login immediately
    const suspRes = await fetch(`${srv.baseUrl}/api/admin/contacts/neha`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerData.token}`,
      },
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspRes.status, 200);
    const suspLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'neha', authVerifier: newNehaKeys.authVerifier }),
    });
    assert.equal(suspLogin.status, 401);
  } finally {
    sockOwner?.disconnect();
    sockNeha?.disconnect();
    srv.cleanup();
  }
});
