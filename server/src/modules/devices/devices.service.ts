import crypto from 'node:crypto'
import { prisma } from '../../db.js'
import { hashToken } from '../auth/tokens.js'

/** Generate a device API key; store only its hash, return plaintext once. */
export function newDeviceKey(): { key: string; keyHash: string } {
  const key = 'dev_' + crypto.randomBytes(24).toString('base64url')
  return { key, keyHash: hashToken(key) }
}

export async function provisionDevice(params: {
  farmId: string
  animalId?: string
  type?: 'collar' | 'ear_tag' | 'bolus'
  id?: string
}) {
  const { key, keyHash } = newDeviceKey()
  const id = params.id ?? `DEV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  const device = await prisma.device.create({
    data: {
      id,
      farmId: params.farmId,
      animalId: params.animalId,
      type: params.type ?? 'collar',
      status: 'provisioned',
      keyHash,
    },
  })
  // plaintext key is returned exactly once
  return { device, key }
}

export async function rotateDeviceKey(deviceId: string) {
  const { key, keyHash } = newDeviceKey()
  const device = await prisma.device.update({ where: { id: deviceId }, data: { keyHash } })
  return { device, key }
}
