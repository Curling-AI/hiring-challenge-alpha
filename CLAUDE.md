# CLAUDE.md — Yoga AI Agent (Hiring Challenge Alpha)

## Objetivo

Construir uma aplicação web ponta-a-ponta: um agente AI com tema Yoga que responde perguntas consultando três fontes de dados — banco SQLite, documento filosófico TXT e comandos bash com aprovação do usuário. Stack obrigatória: Node.js, LangChain, LangGraph.

---

## Stack e dependências

```bash
npm init -y
npm install @langchain/core @langchain/langgraph @langchain/anthropic \
  langchain better-sqlite3 express cors dotenv
```

Usar o modelo `claude-sonnet-4-20250514` via `@langchain/anthropic`.

---

## Estrutura de arquivos a criar

```
hiring-challenge-alpha/
├── data/
│   ├── sqlite/
│   │   └── yoga.db          # banco SQLite com dados de yoga
│   └── documents/
│       └── patanjali.txt    # texto filosófico dos Yogasūtras
├── src/
│   ├── tools/
│   │   ├── sqliteTool.ts    # consulta ao yoga.db
│   │   ├── documentTool.ts  # leitura e busca no TXT
│   │   └── bashTool.ts      # execução de bash com aprovação
│   ├── agent/
│   │   ├── tools.ts         # exporta as 3 tools registradas no LangChain
│   │   └── graph.ts         # LangGraph workflow com nós: router → executor → synthesizer
│   ├── server/
│   │   └── index.ts         # Express server com endpoint POST /chat
│   └── web/
│       └── index.html       # interface de chat completa (single file)
├── .env.example
├── .env                     # não commitar
├── package.json
├── tsconfig.json
└── README.md
```

---

## Fase 1 — Setup inicial

1. Garantir que o repositório foi clonado do fork de `Curling-AI/hiring-challenge-alpha`
2. Criar a estrutura de pastas acima
3. Criar `.env.example`:
   ```
   ANTHROPIC_API_KEY=your_key_here
   PORT=3000
   ```
4. Criar `.env` com a chave real (já definida no ambiente ou será solicitada)
5. Criar `tsconfig.json` com `module: commonjs`, `target: ES2020`, `outDir: dist`
6. Adicionar scripts no `package.json`: `build`, `start`, `dev`

---

## Fase 2 — Dados de exemplo

### 2a. Banco SQLite (`data/sqlite/yoga.db`)

Criar o banco usando `better-sqlite3` via script Node.js (`scripts/seed.ts`).

Tabelas e dados mínimos:

**chakras** (7 registros)
```sql
CREATE TABLE chakras (
  id INTEGER PRIMARY KEY,
  name_sanskrit TEXT,
  name_popular TEXT,
  location TEXT,
  element TEXT,
  bija_mantra TEXT,
  color TEXT
);
```
Inserir: Muladhara, Svadhisthana, Manipura, Anahata, Vishuddha, Ajna, Sahasrara com todos os campos.

**asanas** (mínimo 20 registros)
```sql
CREATE TABLE asanas (
  id INTEGER PRIMARY KEY,
  name_sanskrit TEXT,
  name_popular TEXT,
  category TEXT,        -- standing, seated, inversion, backbend, forward_fold, twist, balancing
  level TEXT,           -- beginner, intermediate, advanced
  benefits TEXT,        -- texto livre
  chakras_activated TEXT -- ids separados por vírgula: "4,5"
);
```
Inserir exemplos reais: Tadasana, Vrikshasana, Adho Mukha Svanasana, Balasana, Trikonasana, Bhujangasana, Setu Bandhasana, Sirsasana, Savasana, Uttanasana, Virabhadrasana I/II/III, Paschimottanasana, Ardha Matsyendrasana, Natarajasana, Bakasana, Halasana, Sarvangasana, Ustrasana, Dhanurasana.

**pranayamas** (mínimo 8 registros)
```sql
CREATE TABLE pranayamas (
  id INTEGER PRIMARY KEY,
  name TEXT,
  technique TEXT,
  duration_minutes INTEGER,
  effect TEXT,           -- calming, energizing, balancing
  contraindications TEXT
);
```
Inserir: Nadi Shodhana, Kapalabhati, Ujjayi, Bhramari, Sitali, Surya Bhedana, Chandra Bhedana, Bhastrika.

**series** + **series_asanas**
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
  order_index INTEGER,
  hold_seconds INTEGER
);
```
Inserir: Surya Namaskar A (12 movimentos), sequência para iniciantes (8 posturas), sequência para ansiedade (6 posturas).

### 2b. Documento filosófico (`data/documents/patanjali.txt`)

Criar arquivo TXT com conteúdo real e substancial sobre:

```
# Yogasūtras de Patañjali — Resumo e Comentários

## Pada I — Samadhi Pada (Sobre a Contemplação)
[Sutra 1.1 a 1.51 — tradução + comentário de cada]

## Pada II — Sadhana Pada (Sobre a Prática)
[Sutra 2.1 a 2.55 — foco nos Kleshas, Ashtanga Yoga, Yamas e Niyamas]

## Os Cinco Kleshas
Avidya (ignorância), Asmita (ego), Raga (apego), Dvesha (aversão), Abhinivesha (medo da morte)

## Os Oito Membros do Yoga (Ashtanga)
Yama, Niyama, Asana, Pranayama, Pratyahara, Dharana, Dhyana, Samadhi

## Os Três Gunas
Tamas, Rajas, Sattva — como influenciam a mente e a prática

## Os Cinco Koshas
Annamaya Kosha, Pranamaya Kosha, Manomaya Kosha, Vijnanamaya Kosha, Anandamaya Kosha

## Os Chakras na Filosofia Yogica
[descrição filosófica de cada chakra]
```

O arquivo deve ter pelo menos 800 linhas com conteúdo real, não placeholder.

---

## Fase 3 — Ferramentas LangChain (`src/tools/`)

### 3a. `sqliteTool.ts`

- Abrir todos os arquivos `.db` encontrados em `data/sqlite/`
- Expor uma tool LangChain com description clara dos schemas disponíveis
- Executar SELECT dinâmico gerado pelo LLM
- Retornar resultado como JSON formatado
- Nunca executar INSERT/UPDATE/DELETE (segurança)
- Incluir o schema completo das tabelas na description da tool para que o LLM saiba o que consultar

### 3b. `documentTool.ts`

- Ler todos os arquivos `.txt` em `data/documents/`
- Fazer busca por relevância (simples: split por parágrafo, score por palavras-chave)
- Retornar os 3-5 trechos mais relevantes para a pergunta
- Incluir qual arquivo e linha de origem em cada trecho

### 3c. `bashTool.ts`

- Receber o comando bash proposto pelo LLM
- NÃO executar automaticamente
- Retornar um objeto `{ requiresApproval: true, command: string, reason: string }`
- O servidor Express vai enviar isso para o frontend, que mostra modal de confirmação
- Só executar após receber aprovação via endpoint POST `/approve-bash`
- Limitar a comandos seguros: apenas `curl`, `echo`, `date`, `cat` (whitelist)

---

## Fase 4 — LangGraph (`src/agent/graph.ts`)

Implementar o workflow com estes nós:

```
[user message]
      ↓
  [router]  ← decide qual tool usar (pode usar mais de uma)
      ↓
 [executor] ← chama as tools necessárias
      ↓
[synthesizer] ← combina resultados e gera resposta final
      ↓
 [response]   ← retorna para o Express
```

- O nó `router` analisa a mensagem e retorna lista de tools a chamar
- O nó `executor` chama cada tool, aguarda aprovação se bash
- O nó `synthesizer` recebe todos os resultados e gera resposta coerente
- Manter memória conversacional (últimas 10 mensagens)
- Incluir metadado `sources_used: string[]` em cada resposta (ex: `["sqlite", "document"]`)

---

## Fase 5 — Express Server (`src/server/index.ts`)

Endpoints:

```
POST /chat
  body: { message: string, history: Message[] }
  response: { answer: string, sources: string[], pendingBash?: { command, reason } }

POST /approve-bash
  body: { command: string, approved: boolean }
  response: { output?: string, error?: string }

GET /
  serve: src/web/index.html
```

- CORS habilitado
- Error handling com mensagens amigáveis
- Log de cada requisição

---

## Fase 6 — Interface Web (`src/web/index.html`)

Single HTML file com CSS e JS inline. Design limpo e funcional:

**Elementos obrigatórios:**
- Campo de input com botão enviar (Enter também funciona)
- Área de chat com bolhas de mensagem (usuário à direita, agente à esquerda)
- Badge de fonte em cada resposta do agente: `SQLite` (amber) / `Documento` (coral) / `Web` (blue) / `Multi` (purple)
- Modal de aprovação para bash commands:
  - Exibe o comando em destaque
  - Razão pela qual o agente quer executar
  - Botões "Aprovar" e "Negar"
- Indicador de loading enquanto o agente processa
- Área de boas-vindas com exemplos de perguntas clicáveis

**Exemplos de perguntas clicáveis na tela inicial:**
```
"Quais asanas ativam o chakra Anahata?"
"O que Patañjali diz sobre os Kleshas?"
"Recomende uma sequência para ansiedade"
"Busque informações sobre Yin Yoga na web"
```

**Visual:**
- Fonte sans-serif, fundo neutro claro
- Cores suaves inspiradas em yoga (tons terrosos, verdes, mostarda)
- Responsivo para mobile

---

## Fase 7 — README.md

O README deve ter:

1. Descrição do projeto (Yoga AI Agent com multi-source)
2. Screenshot ou ASCII art da interface
3. Requisitos (Node.js 18+, chave Anthropic)
4. Setup em 4 comandos:
   ```bash
   git clone <seu-fork>
   cd hiring-challenge-alpha
   cp .env.example .env  # editar com ANTHROPIC_API_KEY
   npm install && npm run seed && npm start
   ```
5. Exemplos de perguntas para cada fonte de dados
6. Descrição da arquitetura (router → executor → synthesizer)
7. Decisões técnicas tomadas

---

## Ordem de execução

Execute nesta sequência exata:

1. Setup (Fase 1) — dependências e config
2. Seed dos dados (Fase 2) — criar yoga.db e patanjali.txt
3. Tools (Fase 3) — implementar as 3 ferramentas
4. Graph (Fase 4) — montar o LangGraph
5. Server (Fase 5) — Express com os endpoints
6. Web (Fase 6) — interface HTML
7. Teste manual de cada pergunta de exemplo
8. README (Fase 7)

Ao final de cada fase, confirmar que não há erros de TypeScript e que o módulo carrega sem erro antes de seguir.

---

## Critérios de qualidade

- Código TypeScript sem `any` desnecessário
- Error handling em todas as chamadas externas
- Comentários explicando decisões de design (em inglês, como o desafio pede)
- Cada tool com description detalhada para o LLM entender quando usá-la
- Logs no servidor indicando qual tool foi acionada
- A interface deve funcionar com `npm start` sem nenhuma configuração adicional além da `.env`

---

## Observação sobre o bash tool

O recrutador avalia o fluxo de aprovação como critério explícito. Garantir que:
- Nenhum comando bash executa sem o usuário ver e aprovar na interface
- O modal mostra comando + razão de forma clara
- Após aprovação, a resposta do comando é integrada na resposta final do agente
- Após negação, o agente responde que não pôde buscar a informação externa
