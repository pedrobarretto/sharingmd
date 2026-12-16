import { parse as yaml } from 'yaml'
import { z } from 'zod'

export const folders = ['memories', 'skills', 'mcps']
export const idSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/)
  .max(64)
  .refine((id) => !Object.hasOwn(Object.prototype, id), 'Nome reservado.')
export const memoryInput = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(200000),
})
const variable = z.string().regex(/^[A-Za-z_][A-Za-z_0-9]*$/)
const stdio = z.strictObject({
  type: z.literal('stdio'),
  command: z
    .string()
    .trim()
    .min(1)
    .regex(/^[^\0\r\n]+$/),
  args: z.array(z.string().regex(/^[^\0]*$/)).default([]),
  env: z.array(variable).default([]),
})
const http = z.strictObject({
  type: z.literal('http'),
  url: z
    .string()
    .url()
    .refine((value) => {
      const u = new URL(value)
      return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash
    }, 'Use uma URL HTTP(S) sem credenciais, parâmetros ou fragmento.'),
  tokenEnv: variable.optional(),
})
export const serverInput = z.discriminatedUnion('type', [stdio, http])

export function validateId(kind, id) {
  idSchema.parse(id)
  if (kind === 'memories' || (kind === 'mcps' && id !== 'sharingmd')) return
  if (kind === 'skills' && /^[a-z0-9-]+$/.test(id) && !['synced', 'anthropic-skills'].includes(id)) return
  throw Error('Categoria inválida ou nome reservado. Para skills use letras minúsculas, números e hífens.')
}

export const skillHeader = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

export function skillInfo(source, id) {
  const header = skillHeader.exec(source)
  if (!header) throw Error('SKILL.md precisa de um cabeçalho YAML entre linhas com ---.')
  const meta = yaml(header[1], { maxAliasCount: 0 })
  if (meta?.name !== id || typeof meta.description !== 'string' || !meta.description.trim())
    throw Error('SKILL.md precisa de name igual a ' + id + ' e description preenchida.')
  return meta.description
}

export function parseItem(kind, id, data) {
  validateId(kind, id)
  if (kind === 'memories') return memoryInput.parse(data)
  if (kind === 'mcps') return { config: serverInput.parse(data) }
  const source = z.string().min(1).parse(data)
  return { source, description: skillInfo(source, id) }
}
