import { DeleteObjectsCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'

import { MEDIA_VARIANT_WIDTHS } from './variant'

export type StoredVariant = { bytes: Uint8Array; contentType: string }

export type VariantStore = {
  get(key: string): Promise<StoredVariant | null>
  put(key: string, variant: StoredVariant): Promise<void>
  remove(keys: string[]): Promise<void>
}

/** Uploads do Payload ficam na raiz do bucket; o prefixo evita qualquer colisão. */
export const variantKey = (width: number, filename: string) => `media-variants/${width}/${filename}`

type MediaFile = {
  filename?: string | null
  filesize?: number | null
  focalX?: number | null
  focalY?: number | null
  _status?: string | null
  sizes?: Record<string, { filename?: string | null } | null | undefined> | null
}

export function mediaVariantKeys(...docs: (MediaFile | null | undefined)[]): string[] {
  const names = new Set<string>()
  for (const doc of docs) {
    if (doc?.filename) names.add(doc.filename)
    for (const size of Object.values(doc?.sizes ?? {})) if (size?.filename) names.add(size.filename)
  }
  return [...names].flatMap((name) => MEDIA_VARIANT_WIDTHS.map((width) => variantKey(width, name)))
}

/** Editar só textos mantém as variantes; arquivo novo ou mídia fora do ar, não. */
export function affectsStoredVariants(doc: MediaFile, previousDoc?: MediaFile | null): boolean {
  if (!previousDoc?.filename) return false
  return doc._status !== 'published'
    || (['filename', 'filesize', 'focalX', 'focalY'] as const).some((field) => doc[field] !== previousDoc[field])
}

let cached: VariantStore | null | undefined

/** Mesmo bucket e credenciais do adaptador de mídia. `null` quando o R2 não está ligado. */
export function getVariantStore(): VariantStore | null {
  if (cached !== undefined) return cached
  const Bucket = process.env.S3_BUCKET
  if (process.env.MEDIA_STORAGE_DRIVER !== 'r2' || !Bucket) return (cached = null)

  const client = new S3Client({
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    },
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
  })

  cached = {
    async get(Key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket, Key }))
        if (!object.Body) return null
        return { bytes: await object.Body.transformToByteArray(), contentType: object.ContentType || 'image/webp' }
      } catch (error) {
        if (error instanceof NoSuchKey) return null
        throw error
      }
    },
    async put(Key, { bytes, contentType }) {
      await client.send(new PutObjectCommand({ Bucket, Key, Body: bytes, ContentType: contentType }))
    },
    async remove(keys) {
      // Limite do S3: 1000 chaves por pedido.
      for (let index = 0; index < keys.length; index += 1000) {
        const result = await client.send(new DeleteObjectsCommand({
          Bucket,
          Delete: { Objects: keys.slice(index, index + 1000).map((Key) => ({ Key })), Quiet: true },
        }))
        if (result.Errors?.length) throw new Error(`${result.Errors.length} variantes não foram apagadas`)
      }
    },
  }
  return cached
}

export async function removeStoredVariants(...docs: (MediaFile | null | undefined)[]) {
  const store = getVariantStore()
  const keys = mediaVariantKeys(...docs)
  if (!store || !keys.length) return
  try {
    await store.remove(keys)
  } catch (error) {
    console.error({ event: 'media.variant.purge_failed', error: error instanceof Error ? error.message : 'unknown_error' })
  }
}
