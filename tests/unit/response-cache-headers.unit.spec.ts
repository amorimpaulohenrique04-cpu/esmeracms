import { describe, expect, it } from 'vitest'

import nextConfig from '../../next.config'
import { Media } from '@/collections/Media'
import { ReportExportFiles } from '@/collections/ReportExportFiles'

function headersOf(collection: { upload?: unknown }) {
  const upload = collection.upload as { modifyResponseHeaders?: (args: { headers: Headers }) => Headers | void }
  const headers = new Headers()
  return upload.modifyResponseHeaders?.({ headers }) || headers
}

describe('cache das respostas de arquivo', () => {
  it('relatório nunca pode ficar em cache compartilhado', () => {
    expect(headersOf(ReportExportFiles).get('Cache-Control')).toBe('private, no-store')
  })

  it('foto entregue fica em cache por um ano', () => {
    expect(headersOf(Media).get('Cache-Control')).toBe('public, max-age=31536000, s-maxage=31536000, immutable')
  })

  it('a regra não vale para a rota inteira, ou erros 403 e 404 também seriam guardados', async () => {
    const config = typeof nextConfig === 'function' ? await (nextConfig as () => Promise<{ headers?: () => Promise<{ source: string }[]> }>)() : nextConfig
    const rules = await config.headers?.() ?? []
    expect(rules.filter((rule) => rule.source.includes('/api/media/file'))).toEqual([])
  })
})
