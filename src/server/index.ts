import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import dotenv from 'dotenv';
import { runAgent, ChatMessage } from '../agent/graph';
import {
  getPendingRequest,
  clearPendingRequest,
  executeBashCommand,
} from '../tools/bashTool';
import {
  createConversation,
  listConversations,
  getConversation,
  appendMessages,
  deleteConversation,
  renameConversation,
} from '../store/conversationStore';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.use(cors());
app.use(express.json());

app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

app.get('/', (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'src', 'web', 'index.html'));
});

// ── Conversation endpoints ────────────────────────────────────────────────────

app.get('/conversations', (_req: Request, res: Response) => {
  try {
    res.json(listConversations());
  } catch (err) {
    res.status(500).json({ error: 'Failed to list conversations.' });
  }
});

app.get('/conversations/:id', (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const messages = getConversation(id);
    if (!messages.length) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load conversation.' });
  }
});

app.delete('/conversations/:id', (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    deleteConversation(id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

app.patch('/conversations/:id', (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { title } = req.body as { title?: string };
  if (!title) { res.status(400).json({ error: 'title is required.' }); return; }
  try {
    renameConversation(id, title);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to rename conversation.' });
  }
});

// ── Chat ─────────────────────────────────────────────────────────────────────

interface PendingContext {
  originalMessage: string;
  conversationId: string;
  sources: string[];
}
let pendingContext: PendingContext | null = null;

app.post('/chat', async (req: Request, res: Response) => {
  const { message, conversationId: existingId } = req.body as {
    message?: string;
    conversationId?: string;
  };

  if (!message || typeof message !== 'string' || message.trim() === '') {
    res.status(400).json({ error: 'message is required.' });
    return;
  }

  const userMessage = message.trim();

  // Load history from DB if continuing a conversation; otherwise start fresh
  let history: ChatMessage[] = [];
  let conversationId = existingId ?? '';

  if (conversationId) {
    const stored = getConversation(conversationId);
    history = stored.map(m => ({ role: m.role, content: m.content }));
  }

  try {
    console.log(`[chat] "${userMessage.slice(0, 60)}" conv=${conversationId || 'new'}`);
    const response = await runAgent(userMessage, history);

    if (response.pendingBash) {
      // Create conversation now (before approval) so we can save after
      if (!conversationId) conversationId = createConversation(userMessage);
      pendingContext = { originalMessage: userMessage, conversationId, sources: response.sources };
      console.log(`[chat] Bash approval required: ${response.pendingBash.command}`);
      res.json({ ...response, conversationId });
      return;
    }

    // Persist the exchange
    if (!conversationId) conversationId = createConversation(userMessage);
    appendMessages(conversationId, userMessage, response.answer, response.sources);

    console.log(`[chat] Sources: ${response.sources.join(', ') || 'none'}`);
    res.json({ ...response, conversationId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[chat] Error: ${msg}`);
    res.status(500).json({ error: 'An error occurred while processing your request. Please try again.' });
  }
});

// ── Bash approval ─────────────────────────────────────────────────────────────

app.post('/approve-bash', async (req: Request, res: Response) => {
  const { command, approved } = req.body as { command?: string; approved?: boolean };

  const pending = getPendingRequest();
  if (!pending) { res.status(400).json({ error: 'No bash command is pending approval.' }); return; }
  if (pending.command !== command) { res.status(400).json({ error: 'Command mismatch.' }); return; }

  clearPendingRequest();
  const ctx = pendingContext;
  pendingContext = null;

  if (!approved) {
    console.log(`[bash] Denied: ${command}`);
    const answer = 'O usuário optou por não executar o comando. Não foi possível buscar as informações externas solicitadas.';
    if (ctx) appendMessages(ctx.conversationId, ctx.originalMessage, answer, []);
    res.json({ answer, sources: [], conversationId: ctx?.conversationId });
    return;
  }

  console.log(`[bash] Approved: ${command}`);
  try {
    const output = await executeBashCommand(command);
    console.log(`[bash] Output (${output.length} chars)`);

    let answer = '';
    let finalSources: string[] = ['bash'];

    if (ctx) {
      const storedHistory = getConversation(ctx.conversationId);
      const enrichedHistory: ChatMessage[] = [
        ...storedHistory.map(m => ({ role: m.role, content: m.content })),
        { role: 'user', content: ctx.originalMessage },
        {
          role: 'assistant',
          content: `Executei o comando \`${command}\` e obtive:\n\n\`\`\`\n${output}\n\`\`\`\n\nVou sintetizar uma resposta com base nisso.`,
        },
      ];

      const finalResponse = await runAgent(
        'Com base no resultado do comando acima, responda à minha pergunta original de forma completa e organizada.',
        enrichedHistory
      );

      answer = finalResponse.answer;
      finalSources = [...new Set([...(ctx.sources), 'bash', ...(finalResponse.sources)])];
      appendMessages(ctx.conversationId, ctx.originalMessage, answer, finalSources);
    } else {
      answer = `Resultado do comando \`${command}\`:\n\`\`\`\n${output}\n\`\`\``;
    }

    res.json({ answer, sources: finalSources, conversationId: ctx?.conversationId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[bash] Error: ${msg}`);
    res.status(500).json({ error: `Erro ao executar o comando: ${msg}` });
  }
});

app.listen(PORT, () => {
  console.log(`\n🧘 Yoga AI Agent running at http://localhost:${PORT}`);
  console.log(`   ANTHROPIC_API_KEY: ${process.env.ANTHROPIC_API_KEY ? '✓ set' : '✗ MISSING'}\n`);
});
