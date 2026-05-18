import { StructuredTool } from '@langchain/core/tools';
import { sqliteTool } from '../tools/sqliteTool';
import { documentTool } from '../tools/documentTool';
import { bashTool } from '../tools/bashTool';

// All tools available to the Yoga AI agent
export const agentTools: StructuredTool[] = [sqliteTool, documentTool, bashTool];

export type ToolName = 'sqlite_query' | 'document_search' | 'bash_command';

// Map tool call names to source labels used in the UI
export const toolToSource: Record<string, string> = {
  sqlite_query: 'sqlite',
  document_search: 'document',
  bash_command: 'bash',
};
