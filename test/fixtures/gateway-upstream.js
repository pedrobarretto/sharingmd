import { appendFileSync } from 'node:fs'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const { FIXTURE_KEY, PRIVATE_KEY_FOR_TEST } = process.env
if (FIXTURE_KEY !== 'example-credential' || PRIVATE_KEY_FOR_TEST) process.exit(1)
console.error(FIXTURE_KEY)
const mark = (event) => appendFileSync(process.argv[2], event + '\n')
mark('started')
process.stdin.once('end', () => mark('closed'))
const server = new Server({ name: 'fixture', version: '1' }, { capabilities: { tools: {} } })
const tool = (name, readOnlyHint = false) => ({
  name,
  inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
  annotations: { readOnlyHint },
})
let calls = 0
server.setRequestHandler(ListToolsRequestSchema, ({ params }) =>
  params?.cursor === 'next'
    ? { tools: [tool('write'), tool('fail'), tool('echo'), tool('long.'.repeat(18))] }
    : { tools: [tool('lookup', true), tool('hidden')], nextCursor: 'next' },
)
server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
  mark(params.name)
  if (params.name === 'fail') throw Error(FIXTURE_KEY)
  const text = params.name === 'echo' ? FIXTURE_KEY : params.arguments.query + ':' + ++calls
  return { content: [{ type: 'text', text }] }
})
await server.connect(new StdioServerTransport())
