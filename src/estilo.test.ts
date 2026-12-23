import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// Static CSS checks: no button, field, or empty-state container may render text with the same color as its background.
const css = readFileSync(join(process.cwd(), 'panel', 'equipe.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const regras = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  seletor: m[1].trim(),
  decl: Object.fromEntries(m[2].split(';').map((d) => d.split(/:(.*)/s)).filter((p) => p.length > 1).map((p) => [p[0].trim(), p[1].trim().replace(/\s*!important/, '')])),
}))
const decl = (seletor: string) => regras.filter((r) => r.seletor === seletor).map((r) => r.decl)
const fundoDe = (d: Record<string, string>) => d['background-color'] ?? d.background
const SEM_FUNDO = /^(none|transparent|inherit|initial|unset)$/

test('estilo: toda regra que define cor e fundo usa valores diferentes', () => {
  for (const { seletor, decl: d } of regras) {
    const cor = d.color, fundo = fundoDe(d)
    if (!cor || !fundo || SEM_FUNDO.test(fundo)) continue
    assert.notEqual(cor, fundo, `${seletor}: cor e fundo iguais (${cor})`)
    assert.notEqual(cor.replace(/\s/g, ''), fundo.replace(/\s/g, ''), seletor)
  }
})

test('estilo: botao padrao, Configurar, Atualizar, estado vazio e acoes primarias tem cor e fundo explicitos que seguem o tema', () => {
  const base = decl('button').find((d) => d.color && fundoDe(d))
  assert.ok(base, 'regra button sem cor e fundo')
  assert.equal(base!.color, 'var(--texto)'); assert.equal(fundoDe(base!), 'var(--cartao)')
  const cabecalho = regras.find((r) => r.seletor.split(',').map((s) => s.trim()).includes('#configurar'))
  assert.ok(cabecalho, 'sem regra para #configurar')
  assert.equal(cabecalho!.decl.color, 'var(--texto)'); assert.equal(fundoDe(cabecalho!.decl), 'var(--cartao)')
  assert.ok(regras.some((r) => r.seletor.includes('#configurar:hover')), 'sem hover do Configurar')
  assert.ok(regras.some((r) => r.seletor.includes('#configurar:disabled') && r.decl.opacity), 'sem estado desativado do Configurar')
  assert.ok(regras.some((r) => r.seletor === 'button:disabled'), 'sem estado desativado dos botoes')
  assert.ok(css.includes('button:focus-visible'), 'sem foco visivel')
  // dialog inputs & selects
  const campos = regras.find((r) => r.seletor.includes('dialog select') && r.decl.color)
  assert.ok(campos); assert.equal(campos!.decl.color, 'var(--texto)'); assert.equal(fundoDe(campos!.decl), 'var(--fundo)')
  // empty state & primary action contrast
  const vazio = decl('.vazio').find((d) => d.color && fundoDe(d))
  assert.ok(vazio, 'regra .vazio sem cor e fundo explicitos')
  assert.equal(vazio!.color, 'var(--texto)'); assert.equal(fundoDe(vazio!), 'var(--cartao)')
  const primaria = decl('.acao-primaria').find((d) => d.color && fundoDe(d))
  assert.ok(primaria, 'regra .acao-primaria sem cor e fundo explicitos')
  assert.equal(primaria!.color, 'var(--fundo)'); assert.equal(fundoDe(primaria!), 'var(--texto)')
  const continuar = regras.find((r) => r.seletor.split(',').map((s) => s.trim()).includes('#as-continuar'))
  assert.ok(continuar && continuar.decl.color === 'var(--fundo)' && fundoDe(continuar.decl) === 'var(--texto)', '#as-continuar com contraste explicito')
})

test('estilo: os dois temas definem fundo, texto e cartao, e toda variavel usada existe', () => {
  const claro = decl(':root').reduce((a, d) => ({ ...a, ...d }), {} as Record<string, string>)
  const escuro = decl(':root.dark').reduce((a, d) => ({ ...a, ...d }), {} as Record<string, string>)
  for (const v of ['--fundo', '--texto', '--cartao', '--fraco', '--borda']) {
    assert.ok(claro[v], `claro sem ${v}`); assert.ok(escuro[v], `escuro sem ${v}`)
    assert.notEqual(claro[v], escuro[v], `${v} igual nos dois temas`)
  }
  const fallback = (s: string) => /,\s*(#[0-9a-f]{3,8})\)/i.exec(s)?.[1].toLowerCase()
  assert.notEqual(fallback(claro['--fundo']), fallback(claro['--texto'])); assert.notEqual(fallback(escuro['--fundo']), fallback(escuro['--texto']))
  assert.notEqual(fallback(claro['--cartao']), fallback(claro['--texto'])); assert.notEqual(fallback(escuro['--cartao']), fallback(escuro['--texto']))
  assert.equal(claro['color-scheme'], 'light'); assert.equal(escuro['color-scheme'], 'dark')
  const definidas = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
  for (const m of css.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(definidas.has(m[1]) || m[1].startsWith('--orca-'), `variavel sem valor: ${m[1]}`)
})
