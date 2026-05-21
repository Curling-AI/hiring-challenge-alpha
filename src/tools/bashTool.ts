import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const ALLOWED_COMMANDS = ['curl', 'echo', 'date', 'cat'];

export interface PendingBashRequest {
  command: string;
  reason: string;
}

// Stores the pending bash request between the /chat and /approve-bash calls.
// Only one pending request at a time is needed since the UI blocks further input.
let pendingRequest: PendingBashRequest | null = null;

export function getPendingRequest(): PendingBashRequest | null {
  return pendingRequest;
}

export function clearPendingRequest(): void {
  pendingRequest = null;
}

function getBaseCommand(command: string): string {
  return command.trim().split(/\s+/)[0];
}

function isCommandAllowed(command: string): boolean {
  return ALLOWED_COMMANDS.includes(getBaseCommand(command));
}

// Use bash explicitly so pipelines and Unix commands work correctly on Windows (Git Bash)
const SHELL = process.platform === 'win32' ? 'bash' : '/bin/bash';

export async function executeBashCommand(command: string): Promise<string> {
  if (!isCommandAllowed(command)) {
    throw new Error(
      `Command "${getBaseCommand(command)}" is not in the allowlist. Allowed: ${ALLOWED_COMMANDS.join(', ')}`
    );
  }
  try {
    const { stdout, stderr } = await execAsync(command, { timeout: 15000, shell: SHELL });
    return stdout || stderr || '(command produced no output)';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Command execution failed: ${message}`);
  }
}

export const bashTool = tool(
  async ({ command, reason }) => {
    if (!isCommandAllowed(command)) {
      return JSON.stringify({
        error: `Command "${getBaseCommand(command)}" is not allowed. Permitted: ${ALLOWED_COMMANDS.join(', ')}`,
      });
    }

    // Store the request and return immediately — no blocking Promise.
    // The graph sees this sentinel, stops, and the server returns pendingBash to the frontend.
    // Execution resumes only after the user approves via POST /approve-bash.
    pendingRequest = { command, reason };
    return JSON.stringify({ requiresApproval: true, command, reason });
  },
  {
    name: 'bash_command',
    description: `Propose a bash command to fetch external information WITH USER APPROVAL before execution.
Use this when the user asks to search the web, fetch URLs, or get current external data.

Allowed commands: curl, echo, date, cat

The command will NOT run automatically — the user will see it in a modal and must approve it.
Always provide a clear, honest reason explaining what the command will retrieve.`,
    schema: z.object({
      command: z.string().describe('The bash command to propose. Must start with: curl, echo, date, or cat.'),
      reason: z.string().describe('Clear explanation of why this command is needed and what it will retrieve.'),
    }),
  }
);
