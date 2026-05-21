# Yoga AI Agent — Documento Técnico Completo

> Guia de referência para entrevista técnica: arquitetura, decisões de design e sugestões de refatoração.

---

## Índice

1. [Visão Geral do Sistema](#1-visão-geral-do-sistema)
2. [Stack de Tecnologia](#2-stack-de-tecnologia)
3. [Estrutura de Arquivos](#3-estrutura-de-arquivos)
4. [Arquitetura do Agente (LangGraph)](#4-arquitetura-do-agente-langgraph)
5. [Ferramentas LangChain (Tools)](#5-ferramentas-langchain-tools)
6. [Fluxo de Aprovação do Bash](#6-fluxo-de-aprovação-do-bash)
7. [Servidor Express](#7-servidor-express)
8. [Persistência de Conversas](#8-persistência-de-conversas)
9. [Modelo de Dados (SQLite)](#9-modelo-de-dados-sqlite)
10. [Interface Web (Frontend)](#10-interface-web-frontend)
11. [Ciclo de Vida de uma Requisição](#11-ciclo-de-vida-de-uma-requisição)
12. [Decisões Técnicas Explicadas](#12-decisões-técnicas-explicadas)
13. [Sugestões de Refatoração](#13-sugestões-de-refatoração)

---

## 1. Visão Geral do Sistema

O **Yoga AI Agent** é uma aplicação full-stack conversacional que combina um agente de IA com três fontes de dados distintas:

| Fonte | Descrição | Quando usar |
|-------|-----------|-------------|
| **SQLite** | Banco relacional com dados de Yoga (chakras, asanas, pranayamas, sequências) | Perguntas estruturadas: "quais asanas ativam o chakra X?" |
| **Documento TXT** | Texto filosófico dos Yogasūtras de Patañjali (~800 linhas) | Perguntas filosóficas: "o que Patañjali diz sobre os Kleshas?" |
| **Bash (aprovado)** | Execução de comandos externos (curl, date, echo, cat) com aprovação obrigatória do usuário | Buscas externas, dados em tempo real |

O agente utiliza **LangGraph** para orquestrar um pipeline de três nós (`router → executor → synthesizer`) e o modelo **Claude Sonnet** da Anthropic como backbone de linguagem.

```
Usuário → [Express] → [LangGraph] → [Tools] → [Claude Synthesizer] → Resposta
                           ↑                               ↓
                      Conversas                   Se Bash: pausa e pede aprovação
                      (SQLite)
```

---

## 2. Stack de Tecnologia

### Backend

| Tecnologia | Versão | Papel |
|------------|--------|-------|
| **Node.js** | 18+ | Runtime |
| **TypeScript** | ~5.x | Tipagem estática |
| **Express 5** | ^5.2.1 | Servidor HTTP |
| **LangChain Core** | ^1.1.46 | Abstrações de tools e mensagens |
| **LangGraph** | ^1.3.0 | Orquestração do grafo de agente |
| **@langchain/anthropic** | ^1.3.29 | Integração com Claude |
| **better-sqlite3** | ^12.10.0 | Acesso síncrono ao SQLite |
| **Zod** | (via langchain) | Validação de schema das tools |
| **dotenv** | ^17.4.2 | Variáveis de ambiente |
| **cors** | ^2.8.6 | CORS no Express |

### Frontend

- HTML/CSS/JS puro em um único arquivo (`src/web/index.html`)
- Sem frameworks ou bundlers
- ~785 linhas totais

### Modelo de IA

- `claude-sonnet-4-5` (Anthropic) — usado em dois papéis:
  - **Router model**: com tools vinculadas, temperatura 0.3 (mais determinístico)
  - **Synthesizer model**: sem tools, temperatura 0.5 (mais criativo na síntese)

---

## 3. Estrutura de Arquivos

```
hiring-challenge-alpha/
├── data/
│   ├── sqlite/
│   │   └── yoga.db               # Banco principal: chakras, asanas, etc.
│   ├── documents/
│   │   ├── patanjali.txt         # Yogasūtras (filosofia)
│   │   └── economy_books.txt     # Livros de economia (extra)
│   └── conversations/
│       └── conversations.db      # Runtime: histórico de conversas
├── src/
│   ├── tools/
│   │   ├── sqliteTool.ts         # Tool: consultas SELECT ao yoga.db
│   │   ├── documentTool.ts       # Tool: busca por relevância nos .txt
│   │   └── bashTool.ts           # Tool: proposta de bash (sem execução)
│   ├── agent/
│   │   ├── tools.ts              # Registro e mapeamento das tools
│   │   └── graph.ts              # Workflow LangGraph (3 nós)
│   ├── server/
│   │   └── index.ts              # Express + endpoints REST
│   ├── store/
│   │   └── conversationStore.ts  # CRUD de conversas no SQLite
│   └── web/
│       └── index.html            # UI de chat (single-file)
├── scripts/
│   └── seed.ts                   # Popula o yoga.db com dados reais
├── dist/                          # Compilação TypeScript (gerado)
├── .env                           # ANTHROPIC_API_KEY, PORT
├── .env.example                   # Template da .env
├── package.json
└── tsconfig.json
```

---

## 4. Arquitetura do Agente (LangGraph)

### O que é LangGraph?

LangGraph é uma biblioteca para construir agentes como **grafos de estados**. Cada nó é uma função que recebe o estado atual e retorna um delta de estado. As arestas (edges) determinam qual nó executar a seguir — incluindo arestas condicionais.

### Estado do Grafo (`GraphState`)

```typescript
const GraphState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (x, y) => x.concat(y),  // Acumula mensagens
  }),
  sources_used: Annotation<string[]>({
    reducer: (x, y) => [...new Set([...x, ...y])], // Union sem duplicatas
  }),
});
```

### Os Três Nós

#### Nó 1: `routerNode`

```
Entrada: mensagens do usuário + histórico + system prompt
Saída:   AIMessage com tool_calls[] indicando quais tools usar
```

- Invoca o `routerModel` (Claude com tools vinculadas)
- O Claude analisa a pergunta e decide: precisa de SQLite? de documento? de bash?
- Retorna uma `AIMessage` com zero ou mais `tool_calls`

#### Nó 2: `executorNode`

```
Entrada: AIMessage com tool_calls[]
Saída:   ToolMessage[] com resultados + sources_used[]
```

- Itera sobre cada `tool_call`
- Localiza a tool pelo nome (`sqlite_query`, `document_search`, `bash_command`)
- Executa `tool.invoke(args)`
- Para bash: detecta o sentinel `{ requiresApproval: true }` e interrompe o grafo
- Registra a fonte usada (`'sqlite'`, `'document'`, `'bash'`)

#### Nó 3: `synthesizerNode`

```
Entrada: todas as mensagens acumuladas (incluindo ToolMessages)
Saída:   AIMessage com resposta final em texto natural
```

- Extrai a pergunta original do usuário
- Coleta os resultados de todas as ToolMessages
- Cria um prompt limpo (sem tool_calls — evita erro de API)
- Chama o `synthesizerModel` (Claude sem tools)
- Retorna resposta coerente e contextualizada

### Roteamento Condicional

```
router → [tool_calls presente?]
            ├── SIM → executor → [bash pendente?]
            │                       ├── SIM → END (servidor detecta pendência)
            │                       └── NÃO → synthesizer → END
            └── NÃO → END (Claude respondeu direto, sem tools)
```

### Fluxo de Montagem do Grafo

```typescript
const graph = new StateGraph(GraphState)
  .addNode("router", routerNode)
  .addNode("executor", executorNode)
  .addNode("synthesizer", synthesizerNode)
  .addEdge(START, "router")
  .addConditionalEdges("router", routerDecision)
  .addConditionalEdges("executor", executorDecision)
  .addEdge("synthesizer", END)
  .compile();
```

### Ponto de Entrada: `runAgent()`

```typescript
async function runAgent(message, history): Promise<AgentResponse>
```

1. Chama `buildMessages()` → combina system prompt + histórico + nova mensagem
2. Invoca `graph.invoke({ messages, sources_used: [] })`
3. Verifica se há bash pendente (`getPendingRequest()`)
4. Se sim: retorna `{ pendingBash: { command, reason }, sources }`
5. Se não: extrai resposta final via `extractAnswer()` e retorna

---

## 5. Ferramentas LangChain (Tools)

Cada tool é um `StructuredTool` do LangChain com:
- **name**: identificador único usado pelo modelo
- **description**: instrução para o LLM de quando e como usar
- **schema** (Zod): validação dos argumentos de entrada

### 5.1 `sqliteTool` — sqlite_query

**Objetivo**: Executar queries SELECT dinâmicas no `yoga.db`.

**Segurança**:
```typescript
function isSafeQuery(query: string): boolean {
  const dangerous = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH)\b/i;
  const allowed = /^\s*SELECT\b/i;
  return allowed.test(query) && !dangerous.test(query);
}
```

**Inicialização**: Na importação do módulo, lê o schema completo de todas as tabelas e armazena na variável `SCHEMA` para incluir na `description`. O LLM recebe o schema e sabe quais colunas existem.

**Resposta**:
```json
{ "database": "yoga.db", "rows": [...], "count": 7 }
```

**Ponto de atenção**: O campo `chakras_activated` nas asanas é uma string de IDs separados por vírgula (`"1,4,5"`), não uma chave estrangeira — isso está explícito na description para o LLM.

### 5.2 `documentTool` — document_search

**Objetivo**: Buscar trechos relevantes em arquivos `.txt`.

**Algoritmo de relevância** (sem embeddings — keyword matching):
1. Normaliza query e parágrafos: lowercase + remoção de diacríticos
2. Para cada palavra-chave:
   - Match exato (boundary regex): **+2 pontos**
   - Match parcial (substring): **+1 ponto**
   - Parágrafo começa com `#` (cabeçalho): **+1 bônus**
3. Filtra score > 0, ordena decrescente, retorna top-N (max 8)

**Resposta**:
```json
{
  "results": [
    { "file": "patanjali.txt", "start_line": 142, "relevance_score": 9, "excerpt": "..." }
  ]
}
```

**Carga**: os parágrafos são carregados uma vez na inicialização do módulo (`PARAGRAPHS` global).

### 5.3 `bashTool` — bash_command

**Objetivo**: Propor um comando bash sem executá-lo imediatamente.

**Whitelist de segurança**:
```typescript
const ALLOWED_COMMANDS = ['curl', 'echo', 'date', 'cat'];
```

**Padrão Sentinel**: A tool não executa o comando — ela apenas armazena a solicitação em `pendingRequest` e retorna um objeto marcador:
```json
{ "requiresApproval": true, "command": "curl ...", "reason": "..." }
```

O servidor detecta isso e envia `pendingBash` ao frontend, que exibe o modal de aprovação. A execução real ocorre somente no endpoint `POST /approve-bash`.

---

## 6. Fluxo de Aprovação do Bash

Este é o fluxo mais complexo do sistema e um critério explícito de avaliação.

```
[Frontend] → POST /chat { message }
                ↓
           [runAgent()]
                ↓
         bashTool invocada
                ↓
    pendingRequest = { command, reason }
    retorna sentinel { requiresApproval: true }
                ↓
         executorDecision → END
                ↓
         runAgent detecta getPendingRequest()
                ↓
    retorna { pendingBash: { command, reason }, ... }
                ↓
[Express] → { answer: "", pendingBash: {...} }
                ↓
[Frontend] → exibe modal com comando + razão
                ↓
       Usuário clica "Aprovar" ou "Negar"
                ↓
[Frontend] → POST /approve-bash { command, approved }
                ↓
           [Express]
             ├── approved=false → mensagem de recusa em PT
             └── approved=true
                     ↓
              executeBashCommand(command)
                     ↓
              output = stdout/stderr
                     ↓
              runAgent(originalMessage, history + output)  ← reinvoca!
                     ↓
              synthesizerNode integra output na resposta
```

**Estado compartilhado**: O servidor mantém um objeto `pendingContext` global com:
- `originalMessage` — pergunta original do usuário
- `conversationId` — para persistir ao final
- `sources` — fontes já usadas antes do bash

---

## 7. Servidor Express

### Endpoints

| Método | Path | Descrição |
|--------|------|-----------|
| `GET` | `/` | Serve `src/web/index.html` |
| `GET` | `/conversations` | Lista conversas com contagem de mensagens |
| `GET` | `/conversations/:id` | Carrega histórico de uma conversa |
| `PATCH` | `/conversations/:id` | Renomeia conversa |
| `DELETE` | `/conversations/:id` | Exclui conversa e mensagens |
| `POST` | `/chat` | Mensagem principal para o agente |
| `POST` | `/approve-bash` | Aprovação/negação de comando bash |

### Middleware

```typescript
app.use(cors());
app.use(express.json());
// Log de cada requisição com timestamp
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});
```

### Lógica do `POST /chat`

1. Carrega histórico da conversa (últimas 10 mensagens) via `getConversation()`
2. Chama `runAgent(message, history)`
3. Se `pendingBash`: salva contexto em `pendingContext` e retorna sem persistir
4. Se resposta normal: persiste par user/assistant via `appendMessages()` e retorna

### Criação Automática de Conversa

```typescript
// Na primeira mensagem sem conversationId:
const title = message.slice(0, 60) + (message.length > 60 ? '…' : '');
conversationId = createConversation(title);
```

---

## 8. Persistência de Conversas

### `conversationStore.ts`

Usa uma segunda instância do `better-sqlite3` apontando para `data/conversations/conversations.db`.

#### Schema

```sql
CREATE TABLE conversations (
  id TEXT PRIMARY KEY,           -- UUID
  title TEXT NOT NULL,           -- primeiros 60 chars da primeira mensagem
  created_at INTEGER NOT NULL,   -- Unix timestamp
  updated_at INTEGER NOT NULL
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,            -- 'user' | 'assistant'
  content TEXT NOT NULL,
  sources TEXT DEFAULT '[]',     -- JSON array: ["sqlite", "document"]
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_messages_conv ON messages(conversation_id);
```

#### Funções Exportadas

```typescript
createConversation(firstMessage: string): string        // retorna UUID
listConversations(): ConversationSummary[]              // com message_count
getConversation(id: string): StoredMessage[]           // ordenado por created_at
appendMessages(convId, userContent, assistantContent, sources): void
deleteConversation(id: string): void
renameConversation(id: string, title: string): void
```

**Transação atômica em `appendMessages`**: insere mensagem do usuário e do assistente em uma única transação SQLite, evitando estado inconsistente.

---

## 9. Modelo de Dados (SQLite)

### `yoga.db` — 5 tabelas

#### `chakras` (7 registros)

```sql
CREATE TABLE chakras (
  id INTEGER PRIMARY KEY,   -- 1=Muladhara ... 7=Sahasrara
  name_sanskrit TEXT,
  name_popular TEXT,
  location TEXT,
  element TEXT,
  bija_mantra TEXT,
  color TEXT
);
```

#### `asanas` (21 registros)

```sql
CREATE TABLE asanas (
  id INTEGER PRIMARY KEY,
  name_sanskrit TEXT,
  name_popular TEXT,
  category TEXT,          -- standing|seated|inversion|backbend|forward_fold|twist|balancing
  level TEXT,             -- beginner|intermediate|advanced
  benefits TEXT,
  chakras_activated TEXT  -- IDs separados por vírgula: "1,4,5"
);
```

**Nota**: `chakras_activated` é desnormalizado por design — simplifica consultas do LLM.

#### `pranayamas` (8 registros)

```sql
CREATE TABLE pranayamas (
  id INTEGER PRIMARY KEY,
  name TEXT,
  technique TEXT,
  duration_minutes INTEGER,
  effect TEXT,             -- calming|energizing|balancing
  contraindications TEXT
);
```

#### `series` (3 registros) + `series_asanas` (tabela de junção)

```sql
CREATE TABLE series (
  id INTEGER PRIMARY KEY,
  name TEXT,
  description TEXT,
  duration_minutes INTEGER,
  level TEXT
);

CREATE TABLE series_asanas (
  id INTEGER PRIMARY KEY,
  series_id INTEGER REFERENCES series(id),
  asana_id INTEGER REFERENCES asanas(id),
  order_index INTEGER,     -- posição na sequência
  hold_seconds INTEGER     -- tempo de permanência
);
```

Séries cadastradas: Surya Namaskar A, Sequência para Iniciantes, Sequência para Ansiedade.

---

## 10. Interface Web (Frontend)

### Arquitetura (Single-File HTML)

O arquivo `src/web/index.html` (~785 linhas) contém HTML, CSS e JavaScript embutidos. Não há bundler, framework ou dependências externas — funciona diretamente do Express como arquivo estático.

### Layout

```
┌──────────────────────────────────────────┐
│  Header: 🧘 Yoga AI Agent                │
├──────────┬───────────────────────────────┤
│ Sidebar  │  Chat Area                    │
│          │  ┌────────────────────────┐   │
│ [+ Nova] │  │  Mensagem usuário →   │   │
│          │  │  ← Mensagem agente    │   │
│ Hoje     │  │  [badge: SQLite]       │   │
│  · conv1 │  │                        │   │
│  · conv2 │  └────────────────────────┘   │
│ Ontem    │                               │
│  · conv3 │  [ Digite sua pergunta... ] ▶ │
└──────────┴───────────────────────────────┘
```

### Paleta de Cores

| Elemento | Cor |
|----------|-----|
| Background | `#f5f0eb` (bege claro) |
| Mensagem usuário | `#4a7c59` (verde) |
| Mensagem agente | Branco com borda |
| Acento / botões | `#8b6914` (mostarda) |
| Badge SQLite | `#fef3c7` âmbar |
| Badge Documento | `#fee2e2` coral |
| Badge Bash | `#dbeafe` azul |
| Badge Multi | `#ede9fe` roxo |

### Funcionalidades do Frontend

| Feature | Descrição |
|---------|-----------|
| Animação de digitação | Texto do agente aparece caractere a caractere (~14ms/5 chars) |
| Sidebar de conversas | Agrupado por data (Hoje/Ontem/Mais antigo) com exclusão |
| Modal de aprovação bash | Exibe comando + razão + botões Aprovar/Negar |
| Loading indicator | Três pontos animados enquanto aguarda resposta |
| Exemplos clicáveis | 4 perguntas na tela inicial que pré-preenchem o input |
| Renderização Markdown | Bold, italic, headers, listas, código inline e blocos |
| Proteção XSS | `escapeHtml()` em todo texto de usuário antes de inserir no DOM |
| Responsive | Sidebar vira overlay em telas < 600px |

---

## 11. Ciclo de Vida de uma Requisição

### Pergunta Simples (sem bash)

```
1. Usuário digita "Quais asanas ativam o chakra Anahata?"
2. Frontend → POST /chat { message, conversationId }
3. Express carrega histórico (últimas 10 msgs) do conversations.db
4. runAgent() constrói BaseMessage[] com system prompt + histórico + nova msg
5. LangGraph: router → Claude analisa → tool_call: sqlite_query
6. LangGraph: executor → sqliteTool.invoke("SELECT * FROM asanas WHERE...")
   → yoga.db retorna JSON com asanas que têm "4" em chakras_activated
7. LangGraph: synthesizer → Claude recebe resultado + contexto
   → gera resposta em português explicando os asanas
8. runAgent() retorna { answer: "...", sources: ["sqlite"] }
9. Express → appendMessages() persiste no conversations.db
10. Frontend recebe { answer, sources } → renderiza com badge SQLite
```

### Pergunta com Bash

```
1. Usuário digita "Busque informações sobre Yin Yoga na web"
2. Frontend → POST /chat { message }
3. runAgent() → LangGraph router → tool_call: bash_command
4. executor → bashTool.invoke({ command: "curl ...", reason: "buscar na web" })
   → pendingRequest = { command, reason }
   → retorna sentinel { requiresApproval: true }
5. executorDecision detecta bash pendente → END (sem synthesizer)
6. runAgent() detecta getPendingRequest() → retorna { pendingBash: {...} }
7. Express → NÃO persiste ainda → salva pendingContext
8. Frontend recebe { pendingBash } → exibe modal
9. Usuário clica "Aprovar"
10. Frontend → POST /approve-bash { command, approved: true }
11. Express → executeBashCommand(command) → stdout do curl
12. runAgent(originalMessage, history + "Resultado bash: ...") → synthesizer
13. Express → appendMessages() persiste tudo → retorna resposta final
14. Frontend → renderiza com badge Bash
```

---

## 12. Decisões Técnicas Explicadas

### Por que LangGraph e não ReAct simples?

O ReAct (Reason + Act) executa ferramentas em loop até completar a tarefa. Com bash, isso causaria execução automática sem controle do usuário. O LangGraph permite **nós condicionais explícitos**: o fluxo pode pausar, aguardar input externo (aprovação) e retomar — algo difícil de implementar com ReAct.

### Por que dois modelos Claude separados (router vs synthesizer)?

- **Router** (temp 0.3): precisa ser determinístico ao escolher tools. Temperatura baixa evita escolhas inconsistentes.
- **Synthesizer** (temp 0.5): precisa gerar texto natural e contextualizado. Temperatura levemente maior adiciona fluidez.

Além disso, o synthesizer **não recebe as tools vinculadas** — isso evita que ele tente chamar tools novamente durante a síntese, o que geraria erros de API.

### Por que SQLite para conversas e não um mapa em memória?

Persistência entre reinicializações do servidor. Cada deploy ou restart preserva todo o histórico. Também facilita adicionar autenticação futuramente (múltiplos usuários com conversas separadas).

### Por que keyword matching e não embeddings vetoriais?

O texto filosófico tem ~800 linhas — pequeno o suficiente para busca por palavras-chave ser rápida e precisa. Embeddings adicionariam latência, custos de API de embedding e complexidade de setup sem ganho significativo nessa escala.

### Por que `better-sqlite3` e não `sqlite3` (async)?

`better-sqlite3` é **síncrono**, o que simplifica o código (sem callbacks ou promises para consultas simples). Em Node.js single-threaded, consultas rápidas ao SQLite não bloqueiam o event loop de forma perceptível.

### Por que single-file HTML?

Elimina a necessidade de bundler (Webpack, Vite), servidor de assets separado ou build step do frontend. O recrutador pode verificar o funcionamento com `npm start` sem configuração adicional.

---

## 13. Sugestões de Refatoração

### 13.1 Eliminar Estado Global no `bashTool`

**Problema atual**: `pendingRequest` é uma variável de módulo global em `bashTool.ts`. Em cenário com múltiplos usuários simultâneos, um usuário poderia sobrescrever o estado de outro.

**Refatoração**: passar o estado pelo `GraphState` do LangGraph:
```typescript
// Adicionar ao GraphState:
pendingBash: Annotation<PendingBashRequest | null>

// bashTool retorna o sentinel; executorNode extrai e popula state.pendingBash
// runAgent() verifica state.pendingBash ao invés de getPendingRequest()
```

### 13.2 Eliminar Estado Global no `pendingContext` do Servidor

**Problema atual**: `pendingContext` em `index.ts` é um objeto singleton — quebra com múltiplos usuários paralelos.

**Refatoração**: usar um `Map<conversationId, PendingContext>` indexado por `conversationId`:
```typescript
const pendingContexts = new Map<string, PendingContext>();
// Cada sessão rastreada de forma independente
```

### 13.3 Separar Responsabilidades no `server/index.ts`

**Problema atual**: `index.ts` mistura configuração do servidor, lógica de negócio e rotas.

**Refatoração**: extrair camada de rotas:
```
src/server/
├── index.ts          # Apenas inicialização do app e listen()
├── routes/
│   ├── chat.ts       # POST /chat, POST /approve-bash
│   └── conversations.ts  # CRUD de conversas
└── middleware/
    └── logger.ts     # Middleware de log
```

### 13.4 Tipagem mais Forte no `extractAnswer()`

**Problema atual**: `extractAnswer()` tem lógica de detecção de tipo com `as string | Array<...>` que poderia lançar em runtime.

**Refatoração**: usar type guards explícitos:
```typescript
function isTextContent(c: unknown): c is { type: 'text'; text: string } {
  return typeof c === 'object' && c !== null && 'type' in c && (c as any).type === 'text';
}
```

### 13.5 Adicionar Pool de Conexões SQLite

**Problema atual**: cada requisição abre e fecha a conexão com o banco.

**Refatoração**: manter uma conexão singleton com better-sqlite3 (que é thread-safe para leitura):
```typescript
// conversationStore.ts
let _db: Database | null = null;
function getDb(): Database {
  if (!_db) _db = new Database(DB_PATH);
  return _db;
}
```

### 13.6 Rate Limiting e Validação de Input

**Problema atual**: não há proteção contra abuso da API — um usuário pode enviar requisições ilimitadas.

**Refatoração**: adicionar `express-rate-limit` e sanitização de input:
```typescript
import rateLimit from 'express-rate-limit';
const limiter = rateLimit({ windowMs: 60_000, max: 30 });
app.use('/chat', limiter);
```

### 13.7 Streaming de Resposta

**Problema atual**: o usuário espera a resposta completa antes de ver qualquer texto.

**Refatoração**: usar `StreamingTextResponse` com Server-Sent Events (SSE):
```typescript
// Express: Content-Type: text/event-stream
// Frontend: EventSource API
// LangChain: synthesizerModel.stream() ao invés de .invoke()
```
Isso eliminaria também a necessidade da animação de digitação artificial no frontend.

### 13.8 Melhorar a Busca Documental

**Problema atual**: keyword matching perde contexto semântico — "sofrimento" não encontra resultados sobre "Dukkha".

**Refatoração progressiva**:
1. **Curto prazo**: adicionar dicionário de sinônimos/traduções Sanskrit→PT
2. **Médio prazo**: usar embeddings locais (`@xenova/transformers`) — sem custo de API
3. **Longo prazo**: indexar em vector store (pgvector, Chroma, Qdrant)

### 13.9 Adicionar Testes Automatizados

**Problema atual**: nenhum teste — refatorações futuras são arriscadas.

**Sugestão**:
```
tests/
├── tools/
│   ├── sqliteTool.test.ts    # Testar isSafeQuery(), schema description
│   ├── documentTool.test.ts  # Testar scoreRelevance()
│   └── bashTool.test.ts      # Testar whitelist, sentinel pattern
├── agent/
│   └── graph.test.ts         # Testar roteamento condicional (mock tools)
└── server/
    └── routes.test.ts        # Testar endpoints com supertest
```

### 13.10 Containerização

**Refatoração**: adicionar `Dockerfile` e `docker-compose.yml` para reprodutibilidade:
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist/ ./dist/
COPY data/ ./data/
COPY src/web/ ./src/web/
EXPOSE 3000
CMD ["node", "dist/server/index.js"]
```
