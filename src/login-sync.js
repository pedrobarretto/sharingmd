import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { directory, hash, home, library, read, stat, write } from './store.js'

// One random key per authorization. Only the publisher owns the refresh token.
// Never derive identity from the provider URL or the server name.
export const pairingFile = (id) => join(home, 'oauth', id + '.key')
const folder = join(library, 'logins')

function envelope(key) {
  directory(folder)
  return join(folder, hash(key) + '.enc')
}

export function pairingKey(path) {
  const info = stat(path)
  if (!info?.isFile() || info.uid !== process.getuid() || info.mode & 0o077 || info.size !== 43)
    throw Error('Escolha uma chave de pareamento privada (permissão 600).')
  const key = Buffer.from(read(path), 'base64url')
  if (key.length !== 32) throw Error('Arquivo da chave inválido. Copie a chave de novo do dispositivo em que você entrou.')
  return key
}

// Earlier versions read only access and expires, and ignore the other fields.
export function publish(key, { binding, access, expires, renewed, renews, from }) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from('sharingmd-v1:' + binding))
  const content = JSON.stringify({ access, expires, renewed, renews, from })
  const encrypted = Buffer.concat([cipher.update(content), cipher.final()])
  write(envelope(key), Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url') + '\n')
}

export function receive(key, binding) {
  try {
    const path = envelope(key)
    if (stat(path)?.size > 131072) throw Error()
    const bytes = Buffer.from(read(path), 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from('sharingmd-v1:' + binding))
    cipher.setAuthTag(bytes.subarray(12, 28))
    const data = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()])
    const { access, expires, renewed, renews, from } = JSON.parse(data)
    if (
      typeof access !== 'string' ||
      !/^[\x21-\x7e]+$/.test(access) ||
      !(expires === null || Number.isFinite(expires))
    )
      throw Error()
    return {
      binding,
      access,
      expires,
      paired: true,
      renewed: Number.isFinite(renewed) ? renewed : undefined,
      renews: typeof renews === 'boolean' ? renews : undefined,
      from: typeof from === 'string' && from.length <= 80 ? from : undefined,
    }
  } catch {
    throw Error('Login compartilhado indisponível. Sincronize e confira a chave e o servidor.')
  }
}

export function stopPublishing(id) {
  const path = pairingFile(id)
  if (!stat(path)) return
  rmSync(envelope(pairingKey(path)), { force: true })
  rmSync(path)
}
