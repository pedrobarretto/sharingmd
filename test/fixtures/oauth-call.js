// One authenticated call from a separate process, as an agent session makes it.
import { oauthOptions } from '../../src/oauth.js'

const [id, url] = process.argv.slice(2)
const options = await oauthOptions(id, { type: 'http', url })
await options.fetch(url, { method: 'POST' })
