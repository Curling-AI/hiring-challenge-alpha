# 🧘 Yoga AI Agent — Hiring Challenge Alpha

Um agente de IA com tema Yoga que responde perguntas consultando três fontes de dados: banco SQLite, documento filosófico TXT e comandos bash com aprovação do usuário.

```
┌─────────────────────────────────────────────────────────┐
│                    Yoga AI Agent                        │
│                                                         │
│   ┌────────┐    ┌──────────┐    ┌───────────────────┐  │
│   │  Chat  │───▶│  Agent   │───▶│   Tools           │  │
│   │   UI   │    │ LangGraph│    │  • SQLite Query   │  │
│   │        │◀───│ workflow │◀───│  • Doc Search     │  │
│   └────────┘    └──────────┘    │  • Bash (aproval) │  │
│                                 └───────────────────┘  │
│   router → executor → synthesizer                       │
└─────────────────────────────────────────────────────────┘
```

## Requisitos

- Node.js 18+
- Chave de API da Anthropic (`ANTHROPIC_API_KEY`)

## Setup em 4 comandos

```bash
git clone <seu-fork>
cd hiring-challenge-alpha
cp .env.example .env  # editar com sua ANTHROPIC_API_KEY
npm install && npm run seed && npm start
```

Acesse: **http://localhost:3000**

## Exemplos de perguntas

### Banco SQLite (`sqlite_query`)
- *"Quais asanas ativam o chakra Anahata?"*
- *"Liste todas as pranayamas com efeito calmante"*
- *"Mostre a sequência Surya Namaskar A completa"*
- *"Quais posturas são recomendadas para iniciantes?"*

### Documento filosófico (`document_search`)
- *"O que Patañjali diz sobre os Kleshas?"*
- *"Explique os oito membros do Yoga (Ashtanga)"*
- *"O que são os três Gunas?"*
- *"Qual a diferença entre Samadhi sabija e nirbija?"*

### Bash com aprovação (`bash_command`)
- *"Busque informações sobre Yin Yoga na web"*
- *"Qual é a data e hora atual?"*
- *"Busque artigos recentes sobre meditação mindfulness"*

## Arquitetura

### Fluxo do agente (LangGraph)

```
[mensagem do usuário]
        ↓
    [router]   ← LLM decide quais tools usar
        ↓
  [executor]   ← executa as tools; bash espera aprovação
        ↓
[synthesizer]  ← LLM combina resultados e gera resposta final
        ↓
  [resposta]   ← retornada ao Express → UI
```

### Estrutura de arquivos

```
src/
├── tools/
│   ├── sqliteTool.ts    # SELECT dinâmico no yoga.db
│   ├── documentTool.ts  # busca por relevância em TXT
│   └── bashTool.ts      # propõe bash; aguarda aprovação
├── agent/
│   ├── tools.ts         # exporta as 3 tools LangChain
│   └── graph.ts         # LangGraph: router→executor→synthesizer
├── server/
│   └── index.ts         # Express: todos os endpoints REST
├── store/
│   └── conversationStore.ts  # CRUD de conversas (SQLite)
└── web/
    └── index.html       # Chat UI completa (single file)
data/
├── sqlite/yoga.db                    # chakras, asanas, pranayamas, series
├── documents/
│   ├── patanjali.txt                 # Yogasūtras comentados (~1488 linhas)
│   └── economy_books.txt             # livros de economia (referência extra)
└── conversations/conversations.db    # runtime: histórico de conversas (criado automaticamente)
scripts/
└── seed.ts              # popula o yoga.db
```

### Fontes de dados

| Fonte | Tecnologia | Conteúdo |
|-------|-----------|---------|
| SQLite | `better-sqlite3` | 7 chakras, 21 asanas, 8 pranayamas, 3 séries |
| Documento | busca por palavras-chave | Yogasūtras de Patañjali (~1488 linhas) + livros de economia |
| Bash | `curl`, `echo`, `date`, `cat` | dados externos com aprovação |

## Endpoints do servidor

| Método | Path | Descrição |
|--------|------|-----------|
| `GET` | `/` | Serve a interface web (`index.html`) |
| `GET` | `/conversations` | Lista todas as conversas com contagem de mensagens |
| `GET` | `/conversations/:id` | Carrega o histórico completo de uma conversa |
| `PATCH` | `/conversations/:id` | Renomeia uma conversa (`body: { title }`) |
| `DELETE` | `/conversations/:id` | Exclui conversa e todas as suas mensagens |
| `POST` | `/chat` | Envia mensagem ao agente (`body: { message, conversationId? }`) |
| `POST` | `/approve-bash` | Aprova ou nega execução de comando bash (`body: { command, approved }`) |

### Contrato do `POST /chat`

```
Request:  { message: string, conversationId?: string }
Response: { answer: string, sources: string[], conversationId: string, pendingBash?: { command, reason } }
```

Se `pendingBash` estiver presente na resposta, o agente está aguardando aprovação — chame `POST /approve-bash` para continuar.

## Fluxo de aprovação bash

1. LLM propõe um comando (ex: `curl https://...`)
2. Servidor pausa o agente e retorna `pendingBash` ao frontend
3. Frontend exibe modal com o **comando** e a **razão** clara
4. Usuário clica "Aprovar" ou "Negar"
5. Se aprovado: comando executa, resultado integrado na resposta
6. Se negado: agente informa que não pôde buscar a informação

> Nenhum comando bash executa sem aprovação explícita do usuário.

## Decisões técnicas

- **LangGraph com nós separados** (router/executor/synthesizer) em vez de um ReAct agent genérico — permite controle explícito do fluxo e facilita inserir o passo de aprovação bash entre nós
- **Bash tool com retorno imediato** — quando o LLM chama `bash_command`, a tool armazena o pedido e retorna um sentinel `{ requiresApproval: true }` imediatamente; o servidor devolve `pendingBash` ao frontend sem bloquear; após aprovação do usuário, `POST /approve-bash` executa o comando e chama o synthesizer para gerar a resposta final
- **SQLite read-only** — banco aberto com `{ readonly: true }` e whitelist de SQL (apenas SELECT) para segurança
- **Busca por relevância simples** no documento — sem embeddings ou vector DB, mantendo zero dependências adicionais e latência mínima; adequado para o volume de texto presente
- **Single HTML file** — UI completa sem bundler, framework ou dependências de frontend

## Scripts disponíveis

```bash
npm run seed    # (re)popula o yoga.db com dados de exemplo
npm start       # compila e inicia o servidor
npm run dev     # ts-node direto (development)
npm run build   # compila TypeScript → dist/
```
