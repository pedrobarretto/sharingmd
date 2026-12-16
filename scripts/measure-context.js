// Run unchanged on both revisions. Only a temporary library and a local Worker are used.
import { mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testPortal } from '../test/worker-fixture.js'

const home = mkdtempSync(join(tmpdir(), 'sharing-context-'))
process.env.SHARINGMD_HOME = home
const { locked, save, search, location } = await import('../src/store.js')
const query = 'publicação canário'
const intro = 'Publicação. ' + 'Histórico de versões. '.repeat(400)
const answer = 'Ativar em 5% das contas.'
const body = intro + '\n## Procedimento\nPublicação canário. ' + answer
try {
  await locked(() => {
    save({ kind: 'memories', id: 'recipe', data: { title: 'Guia', body } })
    utimesSync(location('memories', 'recipe'), 1, 1)
    for (let i = 0; i < 31; i++) {
      save({ kind: 'memories', id: 'n' + i, data: { title: 'Arquivo', body: intro + 'canário' } })
    }
    const results = search(query)
    const target = results.findIndex((row) => row.id === 'recipe')
    console.log({
      matches: results.length,
      rank: target + 1,
      answerInExcerpt: results[target].excerpt.includes(answer),
    })
  })
} finally {
  rmSync(home, { recursive: true, force: true })
}

const { send, mcp, close } = await testPortal()
try {
  const data = '---\nname: build\ndescription: Check releases\n---\n' + body
  const owner = async (input) => (await send('alice', input)).json()
  const {
    skills: [skill],
  } = await owner({ action: 'save', kind: 'skills', id: 'build', data })
  const { key } = await owner({
    action: 'grant',
    name: 'Demo',
    role: 'reader',
    items: [{ kind: 'skills', id: skill.id, version: skill.version }],
  })
  async function call(name, args) {
    const response = await mcp(key, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    })
    const { result } = await response.json()
    if (result.isError) throw Error(name)
    return result.content[0].text
  }
  const page = await call('search_skills', { query })
  const full = await call('read_skill', { id: skill.id })
  console.log({
    searchBytes: Buffer.byteLength(page),
    readBytes: Buffer.byteLength(full),
    answerInSearch: page.includes(answer),
    answerInRead: full.includes(answer),
  })
} finally {
  await close()
}
