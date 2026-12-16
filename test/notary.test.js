import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { notarize } from '../macos/notary.mjs'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const credentials = { key: privateKey, kid: 'test-key', iss: randomUUID() }
const file = 'macos/VERSION'
const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
const endpoint = 'https://appstoreconnect.apple.com/notary/v2/submissions'
const id = randomUUID()
const attributes = {
  awsAccessKeyId: 'temporary', awsSecretAccessKey: 'secret', awsSessionToken: 'session',
  bucket: 'apple-bucket', object: 'apple-object',
}
const submission = () => Response.json({ data: { id, attributes } })
const wait = async () => {}

test('Apple receives short-lived signed requests and S3 receives only the temporary credentials', async () => {
  let uploaded = false
  let polls = 0
  await notarize(file, credentials, {
    wait,
    request(url, options) {
      assert.equal(options.redirect, 'error')
      const [header, claims, signature] = options.headers.Authorization.slice(7).split('.')
      assert.ok(verify('sha256', Buffer.from(header + '.' + claims),
        { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')))
      assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'ES256', kid: credentials.kid, typ: 'JWT' })
      const payload = JSON.parse(Buffer.from(claims, 'base64url'))
      assert.equal(payload.iss, credentials.iss)
      assert.equal(payload.aud, 'appstoreconnect-v1')
      assert.equal(payload.exp - payload.iat, 300)
      if (options.method === 'POST') {
        assert.equal(url, endpoint)
        assert.deepEqual(JSON.parse(options.body), { submissionName: 'VERSION', sha256: hash })
        return submission()
      }
      assert.ok(uploaded)
      assert.equal(url, endpoint + '/' + id)
      if (++polls === 1) return new Response(null, { status: 503 })
      const status = polls === 2 ? 'In Progress' : 'Accepted'
      return Response.json({ data: { id: id.toUpperCase(), attributes: { status } } })
    },
    run(command, args, options) {
      assert.equal(command, 'aws')
      assert.equal(options.stdio, 'ignore')
      assert.deepEqual(args, [
        's3api', 'put-object', '--region', 'us-west-2', '--bucket', attributes.bucket,
        '--key', attributes.object, '--body', file, '--checksum-sha256', Buffer.from(hash, 'hex').toString('base64'),
      ])
      assert.deepEqual(options.env, {
        PATH: process.env.PATH, AWS_ACCESS_KEY_ID: 'temporary', AWS_SECRET_ACCESS_KEY: 'secret',
        AWS_SESSION_TOKEN: 'session', AWS_PAGER: '',
      })
      uploaded = true
      return { status: 0 }
    },
  })
  assert.equal(polls, 3)
})

test('Failed authentication, missing temporary credentials and upload errors stop the release', async () => {
  const run = () => assert.fail('Unexpected S3 upload')
  await assert.rejects(notarize(file, credentials, {
    wait, run, request: () => new Response('private response', { status: 401 }),
  }), { message: 'Apple Notary API HTTP 401' })
  await assert.rejects(notarize(file, credentials, {
    wait, run, request: () => Response.json({ data: { id, attributes: {} } }),
  }), /incompleta/)
  await assert.rejects(notarize(file, credentials, {
    wait, run: () => ({ status: 1 }), request: submission,
  }), /S3/)
})

test('Only an accepted result for this submission can reach stapling', async () => {
  for (const result of [{ id, status: 'Invalid' }, { id: randomUUID(), status: 'Accepted' }]) {
    await assert.rejects(notarize(file, credentials, {
      wait, run: () => ({ status: 0 }),
      request: url => url === endpoint ? submission()
        : Response.json({ data: { id: result.id, attributes: { status: result.status } } }),
    }), /não aceita|inesperado/)
  }
})
