// Imagem grande (acima do limite da ponte do Orca): o worker diz quantos pedaços ela tem, o painel os pede um a um, junta e reduz aqui
// no navegador. Assim uma foto de 300 KB aparece sem Python nem programa externo, e o que passa pela ponte continua pequeno.
import { PADROES } from './padroes.js'

/** Junta pedaços base64 em bytes. Lança erro se o total não bater (a imagem mudou no meio) ou se faltar pedaço. Função pura, testada em src/*.test.ts. */
export function juntaPedacos(partes, bytesEsperados) {
  const blocos = partes.map((p) => Uint8Array.from(atob(p), (c) => c.charCodeAt(0)))
  const total = blocos.reduce((n, b) => n + b.length, 0)
  if (total !== bytesEsperados) throw new Error('imagem incompleta')
  const tudo = new Uint8Array(total); let i = 0
  for (const b of blocos) { tudo.set(b, i); i += b.length }
  return tudo
}

/** Pede os pedaços de `id`, junta e devolve uma Data URL pequena (WebP, até `fotoGrandeLado` px). Devolve null se não der (o painel usa emoji ou inicial). */
export async function fotoGrande(api, alvo, grande) {
  const quem = typeof alvo === 'string' ? { id: alvo } : alvo
  try {
    if (!['png', 'jpeg', 'webp'].includes(grande?.tipo)) return null
    const partes = []
    for (let i = 0; i < grande.pedacos; i++) {
      const r = await api.plugin.request('equipe.foto.parte', { ...quem, i })
      if (r.bytes !== grande.bytes || !r.b64) return null // a imagem mudou: a próxima leitura tenta de novo
      partes.push(r.b64)
    }
    const bytes = juntaPedacos(partes, grande.bytes)
    const img = new Image(); img.src = URL.createObjectURL(new Blob([bytes], { type: `image/${grande.tipo}` }))
    await img.decode()
    const k = Math.min(1, PADROES.fotoGrandeLado / Math.max(img.width, img.height)), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height)
    URL.revokeObjectURL(img.src)
    const u = c.toDataURL('image/webp', 0.85)
    return u.startsWith('data:image/webp') ? u : c.toDataURL('image/png')
  } catch { return null }
}
