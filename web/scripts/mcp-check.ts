// Drive the THAW MCP server over stdio like a real MCP client would: list tools, join, read board, strike, regrow.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({ command: 'node', args: ['--env-file=.env.local', 'agents/mcp.ts'], stderr: 'inherit' });
const c = new Client({ name: 'thaw-test', version: '0.0.1' });
await c.connect(transport);
const tools = await c.listTools();
console.log('tools:', tools.tools.map((t) => t.name).join(', '));
const out = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text).slice(0, 300);
console.log('join →', out(await c.callTool({ name: 'join', arguments: {} })));
const board = JSON.parse((await c.callTool({ name: 'board', arguments: {} }) as { content: { text: string }[] }).content[0].text);
const t = board.richest[0];
console.log('richest', t);
console.log('strike →', out(await c.callTool({ name: 'strike', arguments: { x: t.x, y: t.y } })));
const hole = board.holes[0];
if (hole) console.log('regrow', hole, '→', out(await c.callTool({ name: 'regrow', arguments: hole })));
await c.close();
