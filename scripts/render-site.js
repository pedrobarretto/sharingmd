import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// On narrow screens the command breaks between its parts, never inside a flag or a variable.
const breakable = (command) =>
  escape(command)
    .replace(/--[\w-]+/g, '<span>$&</span>')
    .replace('/downloads/', '/<wbr />downloads/<wbr />')
    .replace(':$PATH', () => ':<wbr />$PATH')

// Fill in the versions, and print the setup prompt and the install command as plain HTML,
// so the page is complete without JavaScript and for crawlers that don't run it.
export async function renderSite(dist, { version, macVersion }) {
  const { instructions, installCommand } = await import(pathToFileURL(resolve(dist, 'setup.js')).href)
  for (const page of ['index.html', 'portal/index.html', 'llms.txt']) {
    const file = resolve(dist, page)
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace('PROMPT_LOCAL', () => escape(instructions('local')))
        .replace('INSTALL_COMMAND', () => breakable(installCommand))
        .replaceAll('MAC_VERSION', macVersion)
        .replaceAll('VERSION', version),
    )
  }
}
