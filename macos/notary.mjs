// The Xcode notarytool process can crash on hosted Macs even during authentication.
// https://developer.apple.com/documentation/notaryapi/submitting-software-for-notarization-over-the-web
import { spawnSync } from 'node:child_process'
import { createHash, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const endpoint = 'https://appstoreconnect.apple.com/notary/v2/submissions'
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

function token({ key, kid, iss }) {
  const iat = Math.floor(Date.now() / 1000)
  const header = encode({ alg: 'ES256', kid, typ: 'JWT' })
  const claims = encode({ iss, iat, exp: iat + 300, aud: 'appstoreconnect-v1' })
  const message = header + '.' + claims
  const signature = sign('sha256', Buffer.from(message), { key, dsaEncoding: 'ieee-p1363' })
  return message + '.' + signature.toString('base64url')
}

export async function notarize(file, credentials, { request = fetch, run = spawnSync, wait = delay } = {}) {
  async function apple(path, body) {
    const response = await request(endpoint + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token(credentials), 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      body: body && JSON.stringify(body),
    })
    // Retry a transient status lookup without ever duplicating a submission.
    if (!body && (response.status === 429 || response.status >= 500)) return null
    if (!response.ok) throw Error('Apple Notary API HTTP ' + response.status)
    return (await response.json()).data
  }

  const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
  const { id, attributes } = await apple('', { submissionName: basename(file), sha256 })
  const { bucket, object, awsAccessKeyId, awsSecretAccessKey, awsSessionToken } = attributes
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
      ![bucket, object, awsAccessKeyId, awsSecretAccessKey, awsSessionToken].every(v => typeof v === 'string' && v))
    throw Error('Resposta incompleta da Apple')
  console.log('Submissão de', basename(file), id)
  // Only Apple's temporary S3 credentials go to the AWS CLI. Never log its output.
  const upload = run('aws', [
    's3api', 'put-object', '--region', 'us-west-2', '--bucket', bucket, '--key', object,
    '--body', file, '--checksum-sha256', Buffer.from(sha256, 'hex').toString('base64'),
  ], {
    env: {
      PATH: process.env.PATH,
      AWS_ACCESS_KEY_ID: awsAccessKeyId,
      AWS_SECRET_ACCESS_KEY: awsSecretAccessKey,
      AWS_SESSION_TOKEN: awsSessionToken,
      AWS_PAGER: '',
    },
    stdio: 'ignore',
    timeout: 180000,
  })
  if (upload.status !== 0) throw Error('Falha ao enviar o arquivo da submissão para o S3')

  const deadline = Date.now() + 25 * 60 * 1000
  while (Date.now() < deadline) {
    await wait(10000)
    const result = await apple('/' + id)
    if (result === null) continue
    if (result.id.toLowerCase() !== id.toLowerCase()) throw Error('Identificador de submissão inesperado')
    if (result.attributes.status === 'Accepted') return console.log('Notarização aceita para', basename(file))
    if (result.attributes.status !== 'In Progress') throw Error('Submissão não aceita. Consulte o histórico da Apple.')
  }
  throw Error('Tempo de espera esgotado. Consulte o histórico da Apple antes de reenviar.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { NOTARY_API_KEY, NOTARY_KEY_ID, NOTARY_ISSUER } = process.env
  await notarize(process.argv[2], {
    key: readFileSync(NOTARY_API_KEY),
    kid: NOTARY_KEY_ID.trim(),
    iss: NOTARY_ISSUER.trim(),
  })
}
