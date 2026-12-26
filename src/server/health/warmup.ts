/**
 * Roda a carga até ela funcionar uma vez e depois só confirma que está pronto.
 * A hospedagem repete esta checagem o tempo todo; ela não pode custar banco nem
 * reiniciar o CMS por uma falha passageira do banco.
 */
export function createWarmup(load: () => Promise<boolean>) {
  let done = false
  let running: Promise<boolean> | null = null
  return async () => {
    if (done) return true
    running ??= load().catch(() => false).finally(() => { running = null })
    return (done = await running)
  }
}
