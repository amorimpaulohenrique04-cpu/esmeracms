import type { CollectionConfig } from 'payload'

import { publishedMediaOrAuthenticated, siteEditors } from '../access/roles'
import { affectsStoredVariants, removeStoredVariants } from '../server/media/variantStore'

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {
    singular: 'Mídia',
    plural: 'Mídia',
  },
  admin: {
    group: 'Site',
    useAsTitle: 'filename',
    defaultColumns: ['filename', 'alt', 'updatedAt'],
  },
  access: {
    admin: siteEditors,
    read: publishedMediaOrAuthenticated,
    create: siteEditors,
    update: siteEditors,
    delete: siteEditors,
  },
  hooks: {
    beforeChange: [
      ({ data, operation }) => {
        // Mídia criada pelo importador de produtos já é um asset técnico pronto
        // para a vitrine. O produto continua em rascunho, mas a imagem precisa
        // estar publicada para o contrato do storefront aceitar a galeria.
        if (operation === 'create' && typeof data.sourceSha256 === 'string' && data.sourceSha256.trim()) {
          return { ...data, _status: 'published' }
        }
        return data
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation }) => {
        if (operation === 'update' && affectsStoredVariants(doc, previousDoc)) await removeStoredVariants(doc, previousDoc)
        return doc
      },
    ],
    afterDelete: [({ doc }) => removeStoredVariants(doc)],
  },
  versions: {
    drafts: true,
    maxPerDoc: 30,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: 'Texto alternativo',
      required: true,
      maxLength: 180,
      admin: {
        description: 'Obrigatório para imagens informativas e acessibilidade.',
      },
    },
    {
      name: 'caption',
      type: 'text',
      label: 'Legenda',
    },
    {
      name: 'credit',
      type: 'text',
      label: 'Crédito',
    },
    {
      name: 'sourceSha256',
      type: 'text',
      index: true,
      admin: { hidden: true },
    },
  ],
  upload: {
    // Só chega aqui o arquivo entregue com sucesso. Uma regra por rota também
    // guardaria no CDN, por um ano, os erros 403 e 404.
    modifyResponseHeaders: ({ headers }) => {
      headers.set('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable')
      return headers
    },
    focalPoint: true,
    imageSizes: [
      { name: 'thumb', width: 320, height: 320, position: 'centre' },
      // Derivações legadas com crop, mantidas para outros conteúdos.
      // O storefront de produtos não usa estes cortes: usa gallery/original
      // para preservar a foto inteira em cards com object-fit: contain.
      { name: 'productCard', width: 900, height: 1200, position: 'centre' },
      { name: 'card', width: 900, height: 1125, position: 'centre' },
      { name: 'wide', width: 1800, height: 1200, position: 'centre' },
      // Galeria do modal preserva a proporção original; sem height não há crop.
      { name: 'gallery', width: 1800 },
      // Painéis editoriais Matter/Território usam composição vertical 5:9.
      // Não reutilizar `wide`: isso força um crop 3:2 antes do cover do storefront.
      { name: 'territory', width: 1200, height: 2160, position: 'centre' },
    ],
  },
}
