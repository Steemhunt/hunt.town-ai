import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

test('MCP passes literal arguments to the CLI without a shell', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hunt-town-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'ht'), '#!/usr/bin/env node\nconsole.log(JSON.stringify(process.argv.slice(2)))\n', { mode: 0o700 });
  const { PATH, SMITHERY_SCAN } = process.env;
  t.after(() => {
    process.env.PATH = PATH;
    if (SMITHERY_SCAN === undefined) delete process.env.SMITHERY_SCAN;
    else process.env.SMITHERY_SCAN = SMITHERY_SCAN;
  });
  process.env.PATH = dir + ':' + dirname(process.execPath);
  process.env.SMITHERY_SCAN = '1';
  const { createSandboxServer } = await import('../dist/index.js');
  const server = createSandboxServer();
  const client = new Client({ name: 'test', version: '1' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  t.after(() => client.close());

  const name = "Town's Arts & Crafts";
  const steps = '[{"range": "10", "price": "1"}]';
  const project = await client.callTool({
    name: 'create_project',
    arguments: { name, symbol: 'DEMO', maxSupply: '10', steps },
  });
  assert.deepEqual(JSON.parse(project.content[0].text), [
    'create-project', '--name', name, '--symbol', 'DEMO', '--max-supply', '10', '--steps', steps,
  ]);
  const claim = await client.callTool({
    name: 'claim', arguments: { symbol: 'TEST', donation: '0', tokens: '1' },
  });
  assert.deepEqual(JSON.parse(claim.content[0].text), ['claim', 'TEST', '--tokens', '1', '--donation', '0']);

  for (const symbol of ['--help', '', 42]) {
    const result = await client.callTool({ name: 'project_info', arguments: { symbol } });
    assert.equal(result.isError, true);
  }
});
