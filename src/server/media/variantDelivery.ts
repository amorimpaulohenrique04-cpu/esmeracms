import { canConvert, createMediaVariant } from './variant'
import { type StoredVariant, variantKey, type VariantStore } from './variantStore'

export type VariantDelivery =
  | ({ kind: 'image' } & StoredVariant)
  | { kind: 'missing' }
  | { kind: 'original' }

type DeliveryInput = {
  width: number
  filename: string
  store: VariantStore | null
  readOriginal: () => Promise<Response>
}

const inFlight = new Map<string, Promise<VariantDelivery>>()

function storeFailed(operation: 'get' | 'put', error: unknown) {
  console.warn({
    event: 'media.variant.store_failed',
    operation,
    error: error instanceof Error ? error.message : 'unknown_error',
  })
  return null
}

/**
 * Fora da Vercel a requisição pode chegar com o endereço público ou o do proxy.
 * Ler o original pela porta local evita sair para a internet e voltar.
 */
export function internalOrigin(requestOrigin: string, env: Record<string, string | undefined> = process.env) {
  return env.VERCEL === '1' ? requestOrigin : `http://127.0.0.1:${env.PORT || 3000}`
}

async function produce(key: string, { width, store, readOriginal }: DeliveryInput): Promise<VariantDelivery> {
  const stored = await store?.get(key).catch((error: unknown) => storeFailed('get', error))
  if (stored) return { kind: 'image', ...stored }

  const source = await readOriginal()
  if (source.status === 404) return { kind: 'missing' }
  if (!source.ok) return { kind: 'original' }

  const contentType = source.headers.get('content-type') ?? ''
  const bytes = Buffer.from(await source.arrayBuffer())
  if (!canConvert(contentType, bytes.length)) return { kind: 'original' }

  const converted = await createMediaVariant(bytes, contentType, width)
  const variant: StoredVariant = converted ? { bytes: converted, contentType: 'image/webp' } : { bytes, contentType }
  await store?.put(key, variant).catch((error: unknown) => storeFailed('put', error))
  return { kind: 'image', ...variant }
}

/** Converte cada variante uma única vez; depois ela sai pronta do armazenamento. */
export function deliverMediaVariant(input: DeliveryInput): Promise<VariantDelivery> {
  const key = variantKey(input.width, input.filename)
  const running = inFlight.get(key)
  if (running) return running
  const delivery = produce(key, input).finally(() => inFlight.delete(key))
  inFlight.set(key, delivery)
  return delivery
}
