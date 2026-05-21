import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import path from 'path';
import fs from 'fs';

interface Paragraph {
  file: string;
  startLine: number;
  text: string;
}

// Load and split all .txt files into paragraphs with line numbers
function loadDocuments(): Paragraph[] {
  const dir = path.join(process.cwd(), 'data', 'documents');
  if (!fs.existsSync(dir)) return [];

  const paragraphs: Paragraph[] = [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt'));

  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file), 'utf-8');
    const lines = content.split('\n');
    let buffer: string[] = [];
    let startLine = 1;

    lines.forEach((line, idx) => {
      if (line.trim() === '' && buffer.length > 0) {
        paragraphs.push({ file, startLine, text: buffer.join('\n') });
        buffer = [];
        startLine = idx + 2;
      } else if (line.trim() !== '') {
        if (buffer.length === 0) startLine = idx + 1;
        buffer.push(line);
      }
    });

    if (buffer.length > 0) {
      paragraphs.push({ file, startLine, text: buffer.join('\n') });
    }
  }

  return paragraphs;
}

// Score a paragraph for relevance to the query using keyword overlap
function scoreRelevance(paragraph: string, query: string): number {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ');

  const queryWords = normalize(query)
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const paraLower = normalize(paragraph);
  let score = 0;

  for (const word of queryWords) {
    // Exact word match gets higher score
    const regex = new RegExp(`\\b${word}\\b`, 'g');
    const matches = paraLower.match(regex);
    if (matches) score += matches.length * 2;
    // Partial match gets lower score
    else if (paraLower.includes(word)) score += 1;
  }

  // Boost score for section headers that match
  if (paragraph.startsWith('#') || paragraph.startsWith('###')) {
    score += 1;
  }

  return score;
}

const PARAGRAPHS = loadDocuments();

export const documentTool = tool(
  async ({ query, max_results }) => {
    if (PARAGRAPHS.length === 0) {
      return JSON.stringify({ error: 'No document files found in data/documents/' });
    }

    const limit = max_results ?? 5;

    // Score all paragraphs and sort by relevance
    const scored = PARAGRAPHS.map((p) => ({
      ...p,
      score: scoreRelevance(p.text, query),
    }))
      .filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (scored.length === 0) {
      return JSON.stringify({
        message: 'No relevant passages found for the query.',
        query,
      });
    }

    const results = scored.map((p) => ({
      file: p.file,
      start_line: p.startLine,
      relevance_score: p.score,
      excerpt: p.text.length > 800 ? p.text.slice(0, 800) + '...' : p.text,
    }));

    return JSON.stringify({ query, results_found: results.length, results });
  },
  {
    name: 'document_search',
    description: `Search the philosophical yoga document collection for relevant passages.
Use this tool when the user asks about:
- Patanjali's Yoga Sutras (Yogasutras)
- The Padas (Samadhi Pada, Sadhana Pada, etc.)
- The Kleshas (Avidya, Asmita, Raga, Dvesha, Abhinivesha)
- The eight limbs of yoga (Ashtanga Yoga — Yama, Niyama, Asana, Pranayama, Pratyahara, Dharana, Dhyana, Samadhi)
- The three Gunas (Tamas, Rajas, Sattva)
- The five Koshas
- Chakras from a philosophical perspective
- Kundalini, Nadis, Prana theory
- Sanskrit terms and philosophy
- States of consciousness (Samadhi, Turiya, etc.)

Returns the most relevant passages with file name and line number.`,
    schema: z.object({
      query: z.string().describe('The search query or topic to look for in the documents.'),
      max_results: z
        .number()
        .optional()
        .describe('Maximum number of passages to return (default: 5, max recommended: 8).'),
    }),
  }
);
