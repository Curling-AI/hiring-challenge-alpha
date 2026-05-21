import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Discover all .db files in data/sqlite/
function getDbFiles(): string[] {
  const dir = path.join(process.cwd(), 'data', 'sqlite');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => path.join(dir, f));
}

// Build a human-readable schema description for the LLM
function getSchemaDescription(): string {
  const files = getDbFiles();
  if (files.length === 0) return 'No SQLite databases found.';

  const parts: string[] = [];
  for (const file of files) {
    const db = new Database(file, { readonly: true });
    const dbName = path.basename(file);

    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`)
      .all() as { name: string }[];

    parts.push(`Database: ${dbName}`);
    for (const { name } of tables) {
      const cols = db.prepare(`PRAGMA table_info(${name})`).all() as {
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }[];
      const colDefs = cols
        .map((c) => `  ${c.name} ${c.type}${c.pk ? ' PK' : ''}${c.notnull ? ' NOT NULL' : ''}`)
        .join('\n');
      parts.push(`Table: ${name}\n${colDefs}`);
    }
    db.close();
  }
  return parts.join('\n\n');
}

const SCHEMA = getSchemaDescription();

// Only SELECT queries are permitted
function isSafeQuery(sql: string): boolean {
  const trimmed = sql.trim().toUpperCase();
  return (
    trimmed.startsWith('SELECT') &&
    !trimmed.includes('INSERT') &&
    !trimmed.includes('UPDATE') &&
    !trimmed.includes('DELETE') &&
    !trimmed.includes('DROP') &&
    !trimmed.includes('ALTER') &&
    !trimmed.includes('CREATE') &&
    !trimmed.includes('ATTACH')
  );
}

export const sqliteTool = tool(
  async ({ query, database }) => {
    const files = getDbFiles();
    if (files.length === 0) {
      return JSON.stringify({ error: 'No SQLite database files found in data/sqlite/' });
    }

    if (!isSafeQuery(query)) {
      return JSON.stringify({ error: 'Only SELECT queries are permitted for safety.' });
    }

    // Use the requested database or the first available one
    let dbFile = files[0];
    if (database) {
      const match = files.find((f) => path.basename(f) === database);
      if (match) dbFile = match;
    }

    try {
      const db = new Database(dbFile, { readonly: true });
      const rows = db.prepare(query).all();
      db.close();
      return JSON.stringify({ database: path.basename(dbFile), rows, count: rows.length });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return JSON.stringify({ error: `Query failed: ${message}` });
    }
  },
  {
    name: 'sqlite_query',
    description: `Query the yoga SQLite database using SELECT statements. Use this tool when the user asks about yoga postures (asanas), breathing techniques (pranayamas), chakras, or yoga sequences (series).

Available schema:
${SCHEMA}

Guidelines:
- Use JOINs to combine tables when needed (e.g. series_asanas joins series and asanas)
- chakras_activated in asanas is a comma-separated string of chakra ids (e.g. "4,5")
- effect in pranayamas is one of: calming, energizing, balancing
- level in asanas is one of: beginner, intermediate, advanced
- category in asanas is one of: standing, seated, inversion, backbend, forward_fold, twist, balancing
- Always write valid SQLite syntax`,
    schema: z.object({
      query: z.string().describe('A valid SQLite SELECT query to execute against the yoga database.'),
      database: z
        .string()
        .optional()
        .describe('Database filename (e.g. yoga.db). Defaults to the first available database.'),
    }),
  }
);
