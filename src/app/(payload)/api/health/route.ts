import type { NextRequest } from 'next/server'

import { createWarmup } from '@/server/health/warmup'
import { internalOrigin } from '@/server/media/variantDelivery'

export const dynamic = 'force-dynamic'

let ready: (() => Promise<boolean>) | undefined

/** GET /api/health: só responde 200 depois que a vitrine carregou uma vez. */
export async function GET(request: NextRequest) {
  ready ??= createWarmup(async () => {
    const url = new URL('/api/storefront/bootstrap', internalOrigin(request.nextUrl.origin))
    return (await fetch(url, { cache: 'no-store' })).ok
  })
  const ok = await ready()
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
}
