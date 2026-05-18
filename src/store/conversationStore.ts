import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  message_count: number;
}

export interface StoredMessage {
  id: number;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: string[];
  created_at: number;
}

const DB_PATH = path.join(process.cwd(), 'data', 'conversations', 'conversations.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    sources TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
`);

export function createConversation(firstUserMessage: string): string {
  const id = randomUUID();
  const now = Date.now();
  const title = firstUserMessage.slice(0, 60) + (firstUserMessage.length > 60 ? '…' : '');
  db.prepare('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(id, title, now, now);
  return id;
}

export function listConversations(): ConversationSummary[] {
  return db.prepare(`
    SELECT c.id, c.title, c.created_at, c.updated_at,
           COUNT(m.id) as message_count
    FROM conversations c
    LEFT JOIN messages m ON m.conversation_id = c.id
    GROUP BY c.id
    ORDER BY c.updated_at DESC
  `).all() as ConversationSummary[];
}

export function getConversation(id: string): StoredMessage[] {
  const rows = db.prepare(
    'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC'
  ).all(id) as (Omit<StoredMessage, 'sources'> & { sources: string })[];

  return rows.map(r => ({ ...r, sources: JSON.parse(r.sources) }));
}

export function appendMessages(
  conversationId: string,
  userContent: string,
  assistantContent: string,
  sources: string[]
): void {
  const now = Date.now();
  const insertMsg = db.prepare(
    'INSERT INTO messages (conversation_id, role, content, sources, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  db.transaction(() => {
    insertMsg.run(conversationId, 'user', userContent, '[]', now);
    insertMsg.run(conversationId, 'assistant', assistantContent, JSON.stringify(sources), now + 1);
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
  })();
}

export function deleteConversation(id: string): void {
  db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
}

export function renameConversation(id: string, title: string): void {
  db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title.slice(0, 60), id);
}
