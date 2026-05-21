import 'dotenv/config';
import { StateGraph, END, START, Annotation } from '@langchain/langgraph';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, BaseMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import { agentTools, toolToSource } from './tools';
import { getPendingRequest } from '../tools/bashTool';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentResponse {
  answer: string;
  sources: string[];
  pendingBash?: { command: string; reason: string };
}

const GraphState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (x, y) => x.concat(y),
    default: () => [],
  }),
  sources_used: Annotation<string[]>({
    reducer: (x, y) => [...new Set([...x, ...y])],
    default: () => [],
  }),
});

// Router model has tools bound so the LLM can emit tool_calls
const routerModel = new ChatAnthropic({
  model: 'claude-sonnet-4-5',
  temperature: 0.3,
}).bindTools(agentTools);

// Synthesizer model has NO tools — it only produces the final text response
const synthesizerModel = new ChatAnthropic({
  model: 'claude-sonnet-4-5',
  temperature: 0.5,
});

const SYSTEM_PROMPT = `You are a knowledgeable and compassionate Yoga AI assistant. You have access to three tools:

1. sqlite_query — Query the yoga database for asanas, chakras, pranayamas, and practice sequences
2. document_search — Search philosophical texts (Patanjali's Yoga Sutras) for wisdom and theory
3. bash_command — Propose a bash command (requires user approval) to fetch external information

Guidelines:
- Always use the most appropriate tool(s) for the question
- For questions about postures, sequences, or pranayamas → use sqlite_query
- For philosophical questions about sutras, kleshas, gunas, koshas → use document_search
- For current external information or web content → use bash_command (it will ask for user approval)
- Combine multiple sources when the question benefits from it
- Respond in the same language the user used (Portuguese or English)
- Be warm, encouraging, and educational in your responses`;

// Router node — decides which tools to call (emits tool_calls or a direct answer)
async function routerNode(state: typeof GraphState.State) {
  const response = await routerModel.invoke(state.messages);
  return { messages: [response] };
}

// Executor node — runs each tool the router requested
async function executorNode(state: typeof GraphState.State) {
  const lastMessage = state.messages[state.messages.length - 1] as AIMessage;

  if (!lastMessage.tool_calls || lastMessage.tool_calls.length === 0) {
    return { messages: [], sources_used: [] };
  }

  const toolMessages: ToolMessage[] = [];
  const newSources: string[] = [];

  for (const toolCall of lastMessage.tool_calls) {
    const matchedTool = agentTools.find((t) => t.name === toolCall.name);

    if (!matchedTool) {
      toolMessages.push(
        new ToolMessage({
          content: JSON.stringify({ error: `Tool "${toolCall.name}" not found.` }),
          tool_call_id: toolCall.id ?? toolCall.name,
        })
      );
      continue;
    }

    const source = toolToSource[toolCall.name];
    if (source) newSources.push(source);

    try {
      const result = await matchedTool.invoke(toolCall.args as Record<string, unknown>);
      toolMessages.push(
        new ToolMessage({
          content: typeof result === 'string' ? result : JSON.stringify(result),
          tool_call_id: toolCall.id ?? toolCall.name,
        })
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toolMessages.push(
        new ToolMessage({
          content: JSON.stringify({ error: message }),
          tool_call_id: toolCall.id ?? toolCall.name,
        })
      );
    }
  }

  return { messages: toolMessages, sources_used: newSources };
}

// Synthesizer node — builds a clean, tool-free prompt from the collected data and generates
// the final natural-language response. This avoids sending tool_use/tool_result blocks to a
// model without tools bound (which causes the Anthropic API to return empty content) and
// avoids sending them to a model WITH tools bound (which causes it to call tools again).
async function synthesizerNode(state: typeof GraphState.State) {
  // Collect the original user question and all tool results from state
  let userQuestion = '';
  const toolResults: string[] = [];

  for (const msg of state.messages) {
    if (msg instanceof HumanMessage && !userQuestion) {
      userQuestion = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
    }
    if (msg instanceof ToolMessage) {
      const raw = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      toolResults.push(raw);
    }
  }

  // Build a fresh, clean prompt — no tool_calls or tool_results in the message chain
  const synthesisPrompt = new HumanMessage(
    `User question: "${userQuestion}"\n\nData retrieved from tools:\n\n${toolResults.join('\n\n---\n\n')}\n\nPlease provide a comprehensive, well-structured answer to the user's question based on the data above. Respond in the same language as the question.`
  );

  const response = await synthesizerModel.invoke([new SystemMessage(SYSTEM_PROMPT), synthesisPrompt]);
  return { messages: [response] };
}

// After router: if it emitted tool_calls → executor; if it answered directly → END
function routerDecision(state: typeof GraphState.State): 'executor' | typeof END {
  const last = state.messages[state.messages.length - 1];
  if (last instanceof AIMessage && last.tool_calls && last.tool_calls.length > 0) {
    return 'executor';
  }
  return END;
}

// After executor: if bash approval is pending → END (server returns pendingBash to client);
// otherwise → synthesizer to generate the final answer from the tool results
function executorDecision(state: typeof GraphState.State): 'synthesizer' | typeof END {
  if (getPendingRequest()) return END;
  return 'synthesizer';
}

const workflow = new StateGraph(GraphState)
  .addNode('router', routerNode)
  .addNode('executor', executorNode)
  .addNode('synthesizer', synthesizerNode)
  .addEdge(START, 'router')
  .addConditionalEdges('router', routerDecision, {
    executor: 'executor',
    [END]: END,
  })
  .addConditionalEdges('executor', executorDecision, {
    synthesizer: 'synthesizer',
    [END]: END,
  })
  .addEdge('synthesizer', END);

export const graph = workflow.compile();

function buildMessages(userMessage: string, history: ChatMessage[]): BaseMessage[] {
  const messages: BaseMessage[] = [new SystemMessage(SYSTEM_PROMPT)];
  for (const msg of history.slice(-10)) {
    messages.push(msg.role === 'user' ? new HumanMessage(msg.content) : new AIMessage(msg.content));
  }
  messages.push(new HumanMessage(userMessage));
  return messages;
}

function extractAnswer(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!(msg instanceof AIMessage)) continue;
    if (msg.tool_calls && msg.tool_calls.length > 0) continue;
    const content = msg.content;
    if (typeof content === 'string' && content.trim()) return content;
    if (Array.isArray(content)) {
      const text = content
        .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
        .map((c) => c.text)
        .join('');
      if (text.trim()) return text;
    }
  }
  return '';
}

export async function runAgent(
  userMessage: string,
  history: ChatMessage[]
): Promise<AgentResponse> {
  const result = await graph.invoke({
    messages: buildMessages(userMessage, history),
    sources_used: [],
  });

  const pending = getPendingRequest();
  if (pending) {
    return {
      answer: '',
      sources: result.sources_used ?? [],
      pendingBash: { command: pending.command, reason: pending.reason },
    };
  }

  return {
    answer: extractAnswer(result.messages),
    sources: result.sources_used ?? [],
  };
}
