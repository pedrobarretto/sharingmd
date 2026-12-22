import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stat } from './store.js'

// The Mac app ships this CLI as cli.mjs beside the launcher that agents run. Elsewhere this is null.
const file = fileURLToPath(import.meta.url)
const launcher = join(dirname(file), 'sharingmd')
export const bundled =
  basename(file) === 'cli.mjs' && stat(launcher)
    ? { launcher, helper: resolve(dirname(file), '../../Helpers/SharingMCP') }
    : null
