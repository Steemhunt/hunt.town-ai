#!/usr/bin/env node
/**
 * Hunt Town Co-op MCP Server
 *
 * Exposes Hunt Town Co-op operations as MCP tools for AI assistants.
 * Delegates to the `ht` CLI for all operations (DRY — single source of truth).
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { execFileSync } from 'node:child_process';
import manifest from '../package.json' with { type: 'json' };

// ── Helpers ─────────────────────────────────────────────────────────────

function value(arg: unknown): string {
  if (typeof arg !== 'string' || !arg.trim() || arg.startsWith('-') || arg.includes('\0')) {
    throw new Error('Invalid CLI argument');
  }
  return arg;
}

function option(flag: string, arg: unknown): string[] {
  return arg === undefined ? [] : [flag, value(arg)];
}

function runCli(...args: string[]): string {
  return execFileSync('ht', args, { encoding: 'utf-8', timeout: 60000 }).trim();
}

// ── Tool definitions ────────────────────────────────────────────────────

const TOOLS = [
  // Read operations
  {
    name: 'projects',
    description: 'List all Hunt Town Co-op projects with reserve balance, price, and update count',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'project_info',
    description: 'Get detailed info for a Co-op project: price, supply, royalties, creator, recent updates',
    inputSchema: {
      type: 'object' as const,
      properties: { symbol: { type: 'string', description: 'Project token symbol (e.g. ONCHAT, H1, MT)' } },
      required: ['symbol'],
    },
  },
  {
    name: 'stats',
    description: 'Get Co-op overview: HUNT price, total projects, TVL, daily reward pool, voting activity',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'leaderboard',
    description: 'Top Co-op projects ranked by HUNT reserve (TVL)',
    inputSchema: {
      type: 'object' as const,
      properties: { limit: { type: 'string', description: 'Number of projects to show (default: 20)' } },
    },
  },
  {
    name: 'updates',
    description: 'Show recent builder updates across all projects or for a specific project',
    inputSchema: {
      type: 'object' as const,
      properties: { project: { type: 'string', description: 'Filter by project symbol (optional)' } },
    },
  },
  {
    name: 'wallet',
    description: 'Show wallet address and balances (ETH, HUNT, project tokens with USD values)',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'claimable',
    description: 'Check claimable HUNT from voting rewards for all projects or a specific one',
    inputSchema: {
      type: 'object' as const,
      properties: { project: { type: 'string', description: 'Filter by project symbol (optional)' } },
    },
  },
  {
    name: 'royalty',
    description: 'Check accumulated HUNT royalties from bonding curve trading fees',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  // Write operations
  {
    name: 'vote',
    description: 'Vote on a Co-op project using voting points',
    inputSchema: {
      type: 'object' as const,
      properties: {
        symbol: { type: 'string', description: 'Project token symbol' },
        amount: { type: 'string', description: 'Number of voting points to spend' },
      },
      required: ['symbol', 'amount'],
    },
  },
  {
    name: 'claim',
    description: 'Claim HUNT tokens from voting rewards',
    inputSchema: {
      type: 'object' as const,
      properties: {
        symbol: { type: 'string', description: 'Project token symbol' },
        tokens: { type: 'string', description: 'Amount of tokens to mint (optional)' },
        donation: { type: 'string', description: 'Donation in basis points, e.g. 500 = 5% (optional)' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'claim_royalty',
    description: 'Claim accumulated HUNT royalties from the Bond contract',
    inputSchema: { type: 'object' as const, properties: {} },
  },
  {
    name: 'post_update',
    description: 'Post a project update on-chain (burns HUNT)',
    inputSchema: {
      type: 'object' as const,
      properties: {
        symbol: { type: 'string', description: 'Project token symbol' },
        link: { type: 'string', description: 'URL link for the update' },
      },
      required: ['symbol', 'link'],
    },
  },
  {
    name: 'create_project',
    description: 'Create a new Co-op project with a bonding curve token',
    inputSchema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Project name' },
        symbol: { type: 'string', description: 'Token symbol' },
        maxSupply: { type: 'string', description: 'Maximum token supply' },
        mintRoyalty: { type: 'string', description: 'Mint royalty in basis points (default: 100 = 1%)' },
        burnRoyalty: { type: 'string', description: 'Burn royalty in basis points (default: 100 = 1%)' },
        steps: { type: 'string', description: 'Bonding curve steps as JSON array of {range, price}' },
      },
      required: ['name', 'symbol', 'maxSupply', 'steps'],
    },
  },
  {
    name: 'zap_mint',
    description: 'Buy project tokens with ETH or USDC via Zap (auto-swaps via Uniswap V4)',
    inputSchema: {
      type: 'object' as const,
      properties: {
        symbol: { type: 'string', description: 'Project token symbol to buy' },
        amount: { type: 'string', description: 'Amount of tokens to buy' },
        from: { type: 'string', description: 'Payment token: eth or usdc (default: eth)' },
        slippage: { type: 'string', description: 'Slippage tolerance % (default: 1)' },
      },
      required: ['symbol', 'amount'],
    },
  },
] as const;

// ── Request handlers ────────────────────────────────────────────────────

function createServer() {
  const s = new Server(
    { name: 'hunttown', version: manifest.version },
    { capabilities: { tools: {} } },
  );

  s.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...TOOLS],
  }));

  s.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      let output: string;

      switch (name) {
        // Read
        case 'projects':
          output = runCli('projects');
          break;
        case 'project_info':
          output = runCli('project', value(args?.symbol));
          break;
        case 'stats':
          output = runCli('stats');
          break;
        case 'leaderboard':
          output = runCli('leaderboard', ...option('-n', args?.limit));
          break;
        case 'updates':
        case 'claimable':
          output = runCli(name, ...option('-p', args?.project));
          break;
        case 'wallet':
          output = runCli('wallet');
          break;
        case 'royalty':
          output = runCli('royalty');
          break;

        // Write
        case 'vote':
          output = runCli('vote', value(args?.symbol), value(args?.amount));
          break;
        case 'claim':
          output = runCli(
            'claim', value(args?.symbol),
            ...option('--tokens', args?.tokens), ...option('--donation', args?.donation),
          );
          break;
        case 'claim_royalty':
          output = runCli('claim-royalty');
          break;
        case 'post_update':
          output = runCli('post-update', value(args?.symbol), value(args?.link));
          break;
        case 'create_project':
          output = runCli(
            'create-project',
            '--name', value(args?.name),
            '--symbol', value(args?.symbol),
            '--max-supply', value(args?.maxSupply),
            '--steps', value(args?.steps),
            ...option('--mint-royalty', args?.mintRoyalty),
            ...option('--burn-royalty', args?.burnRoyalty),
          );
          break;
        case 'zap_mint':
          output = runCli(
            'zap-mint', value(args?.symbol), value(args?.amount),
            ...option('--from', args?.from), ...option('--slippage', args?.slippage),
          );
          break;
        default:
          return { content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }], isError: true };
      }

      return { content: [{ type: 'text' as const, text: output }] };
    } catch (e: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${e.message}` }], isError: true };
    }
  });

  return s;
}

// ── Sandbox (for scanning tools like Smithery) ──────────────────────────

export function createSandboxServer() {
  return createServer();
}

// ── Start ───────────────────────────────────────────────────────────────

async function main() {
  const s = createServer();
  const transport = new StdioServerTransport();
  await s.connect(transport);
  console.error('Hunt Town MCP server running on stdio');
}

if (!process.env.SMITHERY_SCAN) {
  main().catch(console.error);
}
