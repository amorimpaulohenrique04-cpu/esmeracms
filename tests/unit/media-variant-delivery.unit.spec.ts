import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { deliverMediaVariant, internalOrigin } from '@/server/media/variantDelivery'
import { affectsStoredVariants, mediaVariantKeys, type StoredVariant, variantKey, type VariantStore } from '@/server/media/variantStore'

const photo = () => sharp({
  create: { width: 1600, height: 1000, channels: 3, background: '#887766', noise: { type: 'gaussian', mean: 120, sigma: 30 } },
}).jpeg({ quality: 95 }).toBuffer()

/** Armazenamento em memória com o mesmo contrato do R2. */
function memoryStore() {
  const objects = new Map<string, StoredVariant>()
  const store: VariantStore = {
    get: async (key) => objects.get(key) ?? null,
    put: async (key, value) => void objects.set(key, value),
    remove: async (keys) => keys.forEach((key) => objects.delete(key)),
  }
  return { objects, store }
}

const input = { width: 480, filename: 'sofá.jpg' }

describe('entrega de variantes', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('converte uma vez, guarda e depois serve sem buscar o original', async () => {
    const { store } = memoryStore()
    const source = await photo()
    let reads = 0
    const readOriginal = async () => {
      reads += 1
      return new Response(new Uint8Array(source), { headers: { 'Content-Type': 'image/jpeg' } })
    }
    const first = await deliverMediaVariant({ ...input, store, readOriginal })
    const second = await deliverMediaVariant({ ...input, store, readOriginal })
    if (first.kind !== 'image' || second.kind !== 'image') throw new Error('esperava imagem')
    expect((await sharp(first.bytes).metadata()).width).toBe(480)
    expect(second.contentType).toBe('image/webp')
    expect(Buffer.compare(Buffer.from(first.bytes), Buffer.from(second.bytes))).toBe(0)
    expect(reads).toBe(1)
  })

  it('pedidos simultâneos da mesma foto fazem uma conversão só', async () => {
    const source = await photo()
    let reads = 0
    const readOriginal = async () => {
      reads += 1
      return new Response(new Uint8Array(source), { headers: { 'Content-Type': 'image/jpeg' } })
    }
    const results = await Promise.all([1, 2, 3].map(() => deliverMediaVariant({ ...input, store: null, readOriginal })))
    expect(results.map((result) => result.kind)).toEqual(['image', 'image', 'image'])
    expect(reads).toBe(1)
  })

  it('armazenamento fora do ar não impede a foto de aparecer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const source = await photo()
    const down = async () => { throw new Error('indisponível') }
    const result = await deliverMediaVariant({
      ...input,
      store: { get: down, put: down, remove: down },
      readOriginal: async () => new Response(new Uint8Array(source), { headers: { 'Content-Type': 'image/jpeg' } }),
    })
    expect(result.kind).toBe('image')
  })

  it('foto inexistente ou não publicada não é guardada', async () => {
    const { objects, store } = memoryStore()
    const missing = await deliverMediaVariant({ ...input, store, readOriginal: async () => new Response(null, { status: 404 }) })
    const forbidden = await deliverMediaVariant({ ...input, store, readOriginal: async () => new Response(null, { status: 403 }) })
    expect([missing.kind, forbidden.kind, objects.size]).toEqual(['missing', 'original', 0])
  })

  it('arquivo que não é foto convertível volta para o original', async () => {
    const { objects, store } = memoryStore()
    const result = await deliverMediaVariant({
      ...input, store, readOriginal: async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
    })
    expect([result.kind, objects.size]).toEqual(['original', 0])
  })
})

describe('endereço interno', () => {
  it('no contêiner fala consigo mesmo pela porta local', () => {
    expect(internalOrigin('https://cms.exemplo.com', { PORT: '8080' })).toBe('http://127.0.0.1:8080')
    expect(internalOrigin('https://cms.exemplo.com', {})).toBe('http://127.0.0.1:3000')
  })
  it('na Vercel mantém o endereço da requisição', () => {
    expect(internalOrigin('https://cms.exemplo.com', { VERCEL: '1' })).toBe('https://cms.exemplo.com')
  })
})

describe('limpeza das variantes guardadas', () => {
  const doc = { filename: 'a.jpg', filesize: 10, focalX: 50, focalY: 50, _status: 'published', sizes: { card: { filename: 'a-900x1125.jpg' }, wide: { filename: null } } }

  it('cobre o original e os cortes em todas as larguras', () => {
    const keys = mediaVariantKeys(doc)
    expect(keys).toHaveLength(10)
    expect(keys).toEqual(expect.arrayContaining([variantKey(480, 'a.jpg'), variantKey(2000, 'a-900x1125.jpg')]))
  })
  it('mudar só o texto alternativo mantém as variantes', () => {
    expect(affectsStoredVariants({ ...doc, ...{ alt: 'novo' } }, doc)).toBe(false)
  })
  it('trocar o arquivo, o ponto focal ou despublicar limpa', () => {
    expect(affectsStoredVariants({ ...doc, filesize: 11 }, doc)).toBe(true)
    expect(affectsStoredVariants({ ...doc, focalX: 10 }, doc)).toBe(true)
    expect(affectsStoredVariants({ ...doc, _status: 'draft' }, doc)).toBe(true)
  })
})
