import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Single-Owner Hub SQLite database.
 * Stores:
 *  - owner (single developer/receiver record)
 *  - contacts (provisioned usernames with dual-wrapped E2EE thread keys)
 *  - messages (zero-knowledge AES-256-GCM ciphertext per contact thread)
 */
export function createDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS owner (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      salt TEXT NOT NULL,
      auth_verifier_hash TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      username TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      salt TEXT NOT NULL,
      auth_verifier_hash TEXT NOT NULL,
      wrapped_key_contact TEXT NOT NULL,
      wrapped_key_contact_iv TEXT NOT NULL,
      wrapped_key_dev TEXT NOT NULL,
      wrapped_key_dev_iv TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      session_version INTEGER NOT NULL DEFAULT 1,
      last_seen_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      contact_username TEXT NOT NULL,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('owner', 'contact')),
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      msg_type TEXT NOT NULL DEFAULT 'text',
      created_at INTEGER NOT NULL,
      read_at INTEGER,
      FOREIGN KEY (contact_username) REFERENCES contacts(username) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_contact_time
      ON messages(contact_username, created_at ASC);
  `);

  const getOwnerStmt = db.prepare(`SELECT * FROM owner WHERE id = 1`);
  const insertOwnerStmt = db.prepare(`
    INSERT INTO owner (id, username, display_name, salt, auth_verifier_hash, session_version, created_at)
    VALUES (1, ?, ?, ?, ?, 1, ?)
  `);
  const updateOwnerAuthStmt = db.prepare(`
    UPDATE owner
    SET salt = ?, auth_verifier_hash = ?, display_name = ?, session_version = session_version + 1
    WHERE id = 1
  `);

  const getContactStmt = db.prepare(`SELECT * FROM contacts WHERE username = ?`);
  const insertContactStmt = db.prepare(`
    INSERT INTO contacts (
      username, display_name, salt, auth_verifier_hash,
      wrapped_key_contact, wrapped_key_contact_iv,
      wrapped_key_dev, wrapped_key_dev_iv,
      status, session_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?)
  `);
  const listContactsWithStatsStmt = db.prepare(`
    SELECT
      c.*,
      COUNT(m.id) AS message_count,
      MAX(m.created_at) AS last_message_at,
      SUM(CASE WHEN m.sender_role = 'contact' AND m.read_at IS NULL THEN 1 ELSE 0 END) AS unread_count
    FROM contacts c
    LEFT JOIN messages m ON m.contact_username = c.username
    GROUP BY c.username
    ORDER BY COALESCE(MAX(m.created_at), c.created_at) DESC
  `);
  const resetContactPasswordStmt = db.prepare(`
    UPDATE contacts
    SET salt = ?,
        auth_verifier_hash = ?,
        wrapped_key_contact = ?,
        wrapped_key_contact_iv = ?,
        session_version = session_version + 1
    WHERE username = ?
  `);
  const updateContactStatusStmt = db.prepare(`
    UPDATE contacts
    SET status = ?, session_version = session_version + 1
    WHERE username = ?
  `);
  const updateContactDisplayNameStmt = db.prepare(`
    UPDATE contacts SET display_name = ? WHERE username = ?
  `);
  const touchContactSeenStmt = db.prepare(`
    UPDATE contacts SET last_seen_at = ? WHERE username = ?
  `);
  const deleteContactStmt = db.prepare(`DELETE FROM contacts WHERE username = ?`);

  const insertMsgStmt = db.prepare(`
    INSERT OR IGNORE INTO messages (
      id, contact_username, sender_role, ciphertext, iv, msg_type, created_at, read_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  const listMsgsStmt = db.prepare(`
    SELECT id, contact_username, sender_role, ciphertext, iv, msg_type, created_at, read_at
    FROM messages
    WHERE contact_username = ? AND created_at > ?
    ORDER BY created_at ASC
    LIMIT ?
  `);
  const markReadStmt = db.prepare(`
    UPDATE messages
    SET read_at = ?
    WHERE contact_username = ? AND sender_role != ? AND created_at <= ? AND read_at IS NULL
  `);
  const deleteMsgStmt = db.prepare(`
    DELETE FROM messages WHERE id = ? AND contact_username = ?
  `);
  const clearThreadStmt = db.prepare(`
    DELETE FROM messages WHERE contact_username = ?
  `);
  const totalStatsStmt = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM contacts) AS total_contacts,
      (SELECT COUNT(*) FROM contacts WHERE status = 'active') AS active_contacts,
      (SELECT COUNT(*) FROM messages) AS total_messages
  `);

  return {
    getOwner() {
      return getOwnerStmt.get() || null;
    },
    createOwner({ username, displayName, salt, authVerifierHash }) {
      const now = Date.now();
      insertOwnerStmt.run(username, displayName, salt, authVerifierHash, now);
      return getOwnerStmt.get();
    },
    updateOwnerAuth({ displayName, salt, authVerifierHash }) {
      updateOwnerAuthStmt.run(salt, authVerifierHash, displayName);
      return getOwnerStmt.get();
    },

    getContact(username) {
      return getContactStmt.get(username) || null;
    },
    createContact({
      username,
      displayName,
      salt,
      authVerifierHash,
      wrappedKeyContact,
      wrappedKeyContactIv,
      wrappedKeyDev,
      wrappedKeyDevIv,
    }) {
      const now = Date.now();
      insertContactStmt.run(
        username,
        displayName,
        salt,
        authVerifierHash,
        wrappedKeyContact,
        wrappedKeyContactIv,
        wrappedKeyDev,
        wrappedKeyDevIv,
        now
      );
      return getContactStmt.get(username);
    },
    listContactsWithStats() {
      return listContactsWithStatsStmt.all().map((row) => ({
        username: row.username,
        displayName: row.display_name,
        salt: row.salt,
        wrappedKeyDev: row.wrapped_key_dev,
        wrappedKeyDevIv: row.wrapped_key_dev_iv,
        status: row.status,
        sessionVersion: row.session_version,
        lastSeenAt: row.last_seen_at,
        createdAt: row.created_at,
        messageCount: Number(row.message_count || 0),
        lastMessageAt: row.last_message_at || null,
        unreadCount: Number(row.unread_count || 0),
      }));
    },
    resetContactPassword(username, { salt, authVerifierHash, wrappedKeyContact, wrappedKeyContactIv }) {
      const res = resetContactPasswordStmt.run(
        salt,
        authVerifierHash,
        wrappedKeyContact,
        wrappedKeyContactIv,
        username
      );
      return res.changes > 0;
    },
    setContactStatus(username, status) {
      const res = updateContactStatusStmt.run(status, username);
      return res.changes > 0;
    },
    setContactDisplayName(username, displayName) {
      const res = updateContactDisplayNameStmt.run(displayName, username);
      return res.changes > 0;
    },
    touchContactSeen(username) {
      touchContactSeenStmt.run(Date.now(), username);
    },
    deleteContact(username) {
      const res = deleteContactStmt.run(username);
      return res.changes > 0;
    },

    saveMessage({ id, contactUsername, senderRole, ciphertext, iv, msgType = 'text', createdAt }) {
      const ts = Number.isFinite(createdAt) ? createdAt : Date.now();
      insertMsgStmt.run(id, contactUsername, senderRole, ciphertext, iv, msgType, ts);
      return {
        id,
        contactUsername,
        senderRole,
        ciphertext,
        iv,
        msgType,
        createdAt: ts,
        readAt: null,
      };
    },
    listMessages(contactUsername, since = 0, limit = 250) {
      return listMsgsStmt.all(contactUsername, since, limit).map((row) => ({
        id: row.id,
        contactUsername: row.contact_username,
        senderRole: row.sender_role,
        ciphertext: row.ciphertext,
        iv: row.iv,
        msgType: row.msg_type,
        createdAt: row.created_at,
        readAt: row.read_at,
      }));
    },
    markRead(contactUsername, readerRole, upToTimestamp) {
      const now = Date.now();
      const res = markReadStmt.run(now, contactUsername, readerRole, upToTimestamp);
      return { readAt: now, changes: res.changes };
    },
    deleteMessage(contactUsername, messageId) {
      const res = deleteMsgStmt.run(messageId, contactUsername);
      return res.changes > 0;
    },
    clearThread(contactUsername) {
      const res = clearThreadStmt.run(contactUsername);
      return res.changes;
    },
    getStats() {
      const row = totalStatsStmt.get();
      return {
        totalContacts: Number(row?.total_contacts || 0),
        activeContacts: Number(row?.active_contacts || 0),
        totalMessages: Number(row?.total_messages || 0),
      };
    },
    close() {
      db.close();
    },
  };
}
