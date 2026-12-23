// Security tests for paths, config persistence, fallback dir, disk errors (EN/PT-BR, win32/darwin/linux), and public docs.
// All tests run in temporary directories using TEAM_PANEL_CONFIG_DIR / EQUIPE_CONFIG_DIR.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'
import { execFileSync } from 'node:child_process'
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { prepararBase, validarPasta } from './assistente'
import { BOTS, resetarBotsCarregados } from './bots'
import { caminhoBaseValido, definirConfig, gravarConfig, limpaConfig, lerConfigDoDisco, normalizaBase, pastaDeConfig } from './config'
import { seguro } from './criar'
import { entrada, trabalhos } from './dados'
import { mascararCaminhos, mensagemDeDisco, traduzErroDeDisco } from './erros'
import { definirIdeLocale } from './i18n'
import { lerPainelSeguro } from './painel'
import { mkTestDir } from './test-tmp'

const existe = (p: string) => stat(p).then(() => true, () => false)
const casa = homedir()

async function ambiente(preConfig?: string) {
  const raiz = await mkTestDir('equipe-seg-'), cfg = join(raiz, 'cfg')
  delete process.env.TEAM_PANEL_CONFIG_DIR
  process.env.EQUIPE_CONFIG_DIR = cfg
  definirIdeLocale('pt-BR')
  definirConfig({ idioma: 'pt-BR' })
  for (const k of Object.keys(BOTS)) delete BOTS[k]
  resetarBotsCarregados()
  if (preConfig !== undefined) { await mkdir(cfg, { recursive: true }); await writeFile(join(cfg, 'equipe.config.json'), preConfig) }
  const w = await mountWorker({ default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, undefined, { orcaJson: async () => ({ result: { bots: [{ name: 'Ana Bot', agent: 'kiro' }] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
  return { raiz, cfg, arq: join(cfg, 'equipe.config.json'), w }
}
const LADOS = [{ id: 'a', nome: 'A', emoji: '', pistas: ['A1'] }]
const cfg = (extra: Record<string, unknown> = {}) => ({ idioma: 'pt-BR', usuario: 'Ana', baseDir: '', lados: LADOS, assistente: { passo: 7, concluido: true }, ...extra })

test('win32: caminhoBaseValido normalizes paths and rejects traversal, device prefixes, incomplete UNC, roots, system dirs, and home dir', () => {
  const casaWin = 'C:\\Users\\demo'
  const ruins = [
    'C:/Users/x/../../Windows/Equipe', 'C:\\Users\\x\\..\\..\\Windows\\Equipe', '..\\fora', 'C:\\Equipe\\..\\..',
    '\\\\?\\C:\\Windows\\Equipe', '\\\\?\\C:\\Equipe', '\\\\.\\C:\\Equipe', '//?/C:/Equipe',
    '\\\\servidor', '\\\\servidor\\compartilhamento', '\\\\servidor\\compartilhamento\\',
    'C:\\', 'C:/', 'D:\\', 'C:',
    'C:\\Windows', 'c:\\windows\\system32\\Equipe', 'C:\\Program Files\\Equipe', 'C:\\Program Files (x86)\\Equipe', 'C:\\ProgramData\\Equipe',
    casaWin, casaWin + '\\', casaWin.toUpperCase(), 'C:\\Users',
    'relativa/pasta', 'Equipe', '', '   ',
    'C:\\x\\CON', 'C:\\x\\nul.txt', 'C:\\x\\CONIN$', 'C:\\x\\CONOUT$', 'C:\\x\\CONIN$.txt', 'C:\\x\\COM¹', 'C:\\x\\LPT³',
    '\\foo', '/foo', '/Windows/Team', '\\/server\\share\\sub', '//server/share/sub', '\\\\serv:er\\sh:are\\sub',
    'C:\\x\\pasta.', 'C:\\x\\pasta \\sub', 'C:\\x\\a:b', 'C:\\x\\a?b', 'C:\\x\\a*b', 'C:\\x\\a|b'
  ]
  for (const p of ruins) assert.notEqual(caminhoBaseValido(p, 'win32', casaWin, {}, 'pt-BR'), null, JSON.stringify(p) + ' should be rejected')
  assert.notEqual(caminhoBaseValido('C:\\x\\' + 'a'.repeat(1030), 'win32', casaWin, {}, 'pt-BR'), null)
  assert.equal(caminhoBaseValido('C:\\x\\' + 'a'.repeat(300), 'win32', casaWin, {}, 'pt-BR'), null, 'paths up to 1024 chars are allowed')
  assert.notEqual(caminhoBaseValido('C:\\x\\a\u0001b', 'win32', casaWin, {}, 'pt-BR'), null)
  const boas = ['C:\\temp\\equipe nova', casaWin + '\\Documents\\Equipe', 'C:/Users/outra-pessoa/Documents/Equipe', 'D:/Equipe', '\\\\servidor\\compartilhamento\\equipe', ' D:\\Equipe\\ ']
  for (const p of boas) assert.equal(caminhoBaseValido(p, 'win32', casaWin, {}, 'pt-BR'), null, JSON.stringify(p) + ' should be valid: ' + caminhoBaseValido(p, 'win32', casaWin, {}, 'pt-BR'))
  assert.equal(normalizaBase('C:/a/./b//c/', 'win32'), 'C:\\a\\b\\c')
  assert.equal(normalizaBase(' D:/Equipe/ ', 'win32'), 'D:\\Equipe')
  assert.match(caminhoBaseValido('C:/a/../b', 'win32', casaWin, {}, 'pt-BR')!, /".."/)
  assert.match(caminhoBaseValido('\\\\?\\C:\\x', 'win32', casaWin, {}, 'pt-BR')!, /\\\\\?\\/)
  assert.match(caminhoBaseValido('C:\\Windows\\x', 'win32', casaWin, {}, 'pt-BR')!, /sistema/)
  assert.match(caminhoBaseValido(casaWin, 'win32', casaWin, {}, 'pt-BR')!, /subpasta/)
})

test('darwin & linux: caminhoBaseValido, normalizaBase, and pastas.imagens work cross-platform', () => {
  const casaMac = '/Users/alice'
  const ruinsMac = [
    '', 'relative/team', 'C:/Users/alice/Team', '/', '/System', '/System/Library', '/system/team',
    '/Library/Application Support', '/Applications', '/Applications/Team', '/usr/local/team',
    '/bin/x', '/sbin/x', '/etc/team', '/private/tmp/team', '/var/team', '/dev/null',
    '/Volumes', '/Volumes/External', '/Users', '/Users/alice', '/users/alice/', '/Users/alice/../bob/team'
  ]
  for (const p of ruinsMac) assert.notEqual(caminhoBaseValido(p, 'darwin', casaMac, {}, 'en'), null, 'darwin reject: ' + p)
  const boasMac = ['/Users/alice/Documents/Team', '/Users/alice/team', '/Volumes/External/Team', '/Users/bob/Team']
  for (const p of boasMac) assert.equal(caminhoBaseValido(p, 'darwin', casaMac, {}, 'en'), null, 'darwin accept: ' + p + ' -> ' + caminhoBaseValido(p, 'darwin', casaMac, {}, 'en'))
  assert.equal(normalizaBase('/Users/alice/./Documents//Team/', 'darwin'), '/Users/alice/Documents/Team')

  const casaLinux = '/home/alice'
  const ruinsLinux = [
    '', 'relative/team', 'C:\\Users\\alice\\Team', '/', '/bin', '/boot/x', '/dev/x', '/etc/team',
    '/lib/x', '/lib64/x', '/proc/1', '/root/team', '/run/x', '/sbin/x', '/sys/x', '/usr/share/team',
    '/var/log/team', '/home', '/home/alice', '/home/alice/', '/home/alice/../etc'
  ]
  for (const p of ruinsLinux) assert.notEqual(caminhoBaseValido(p, 'linux', casaLinux, {}, 'en'), null, 'linux reject: ' + p)
  // Linux is case-sensitive: /Home/Alice or /Etc/team are distinct from /home/alice and /etc
  const boasLinux = ['/home/alice/Documents/Team', '/home/alice/team', '/opt/team-data', '/mnt/work/team', '/Etc/custom']
  for (const p of boasLinux) assert.equal(caminhoBaseValido(p, 'linux', casaLinux, {}, 'en'), null, 'linux accept: ' + p + ' -> ' + caminhoBaseValido(p, 'linux', casaLinux, {}, 'en'))
  assert.equal(normalizaBase('/home/alice/./team/', 'linux'), '/home/alice/team')

  // pastas.imagens accepts local valid paths (normalized) and rejects UNC, drive-relative, system dirs, and reserved names
  assert.equal(limpaConfig({ pastas: { imagens: ' /Users/alice/avatars/ ' } }, 'darwin', casaMac).pastas.imagens, '/Users/alice/avatars')
  assert.equal(limpaConfig({ pastas: { imagens: '/home/alice/avatars' } }, 'linux', casaLinux).pastas.imagens, '/home/alice/avatars')
  assert.equal(limpaConfig({ pastas: { imagens: '/home/alice/../etc' } }, 'linux', casaLinux).pastas.imagens, '')
  assert.equal(limpaConfig({ pastas: { imagens: '/etc' } }, 'linux', casaLinux).pastas.imagens, '')
  assert.equal(limpaConfig({ pastas: { imagens: '/System/Library' } }, 'darwin', casaMac).pastas.imagens, '')
  assert.equal(limpaConfig({ pastas: { imagens: 'C:/avatars' } }, 'linux', casaLinux).pastas.imagens, '')
  assert.equal(limpaConfig({ pastas: { imagens: ' C:/avatars/ ' } }, 'win32', 'C:\\Users\\demo').pastas.imagens, 'C:\\avatars')
  for (const badImg of ['\\\\attacker\\share\\imgs', '//attacker/share/imgs', '\\/attacker\\share\\imgs', '\\foo', '/foo', 'C:\\Windows\\System32', 'C:\\Users\\demo', 'C:\\x\\CONIN$']) {
    assert.equal(limpaConfig({ pastas: { imagens: badImg } }, 'win32', 'C:\\Users\\demo').pastas.imagens, '', 'pastas.imagens should reject: ' + badImg)
  }
})

test('config dir: TEAM_PANEL_CONFIG_DIR takes precedence over EQUIPE_CONFIG_DIR and lerConfigDoDisco falls back to legacy dir', async () => {
  const raiz = await mkTestDir('equipe-cfgdir-')
  const novo = join(raiz, 'novo'), legado = join(raiz, 'legado')
  try {
    assert.equal(pastaDeConfig({ TEAM_PANEL_CONFIG_DIR: novo, EQUIPE_CONFIG_DIR: legado }, raiz), novo)
    assert.equal(pastaDeConfig({ EQUIPE_CONFIG_DIR: legado }, raiz), legado)
    assert.ok(pastaDeConfig({}, raiz).endsWith('.orca-team-panel'))

    await mkdir(legado, { recursive: true })
    await writeFile(join(legado, 'equipe.config.json'), JSON.stringify({ v: 1, usuario: 'LegacyUser', baseDir: '', lados: LADOS }))
    // New dir has no config yet -> reads legacy dir
    const r1 = await lerConfigDoDisco(novo, legado)
    assert.deepEqual([r1.existe, r1.config.usuario], [true, 'LegacyUser'])

    // Once new dir has a config, new dir wins over legacy
    await mkdir(novo, { recursive: true })
    await writeFile(join(novo, 'equipe.config.json'), JSON.stringify({ v: 1, usuario: 'NewUser', baseDir: '', lados: LADOS }))
    const r2 = await lerConfigDoDisco(novo, legado)
    assert.deepEqual([r2.existe, r2.config.usuario], [true, 'NewUser'])
  } finally { await rm(raiz, { recursive: true, force: true }) }
})

test('baseDir in manually edited config passes the same validation and surfaces a warning', async () => {
  for (const ruim of ['C:\\', 'C:/Windows/Equipe', 'relativa', '\\\\?\\C:\\x', 'C:/a/../b', casa]) {
    assert.equal(limpaConfig({ baseDir: ruim }, 'win32', casa).baseDir, '', JSON.stringify(ruim))
  }
  assert.equal(limpaConfig({ baseDir: 'D:/Equipe/' }, 'win32', casa).baseDir, 'D:\\Equipe')
  assert.equal(limpaConfig({ pastas: { imagens: 'C:/x/../y' } }, 'win32', casa).pastas.imagens, '')
  assert.equal(limpaConfig({ pastas: { imagens: '\\\\?\\C:\\y' } }, 'win32', casa).pastas.imagens, '')
  const { raiz, w } = await ambiente(JSON.stringify({ v: 1, idioma: 'pt-BR', usuario: 'Ana', baseDir: 'C:/Windows/Equipe', lados: LADOS }))
  try {
    const e = await w.request('equipe.estado')
    assert.equal(e.config.baseDir, ''); assert.equal(e.soOrca, true); assert.ok(e.aviso?.includes('não vale') && e.aviso.includes('sistema'), e.aviso)
    const g = await w.request('equipe.config.gravar', { config: cfg({ baseDir: 'C:/a/../Windows/x' }) }); assert.equal(g.ok, false); assert.match(g.erro, /"\.\."/)
    const v = await w.request('equipe.pasta.validar', { caminho: 'C:\\Users\\x\\..\\..\\Windows\\Equipe' }); assert.equal(v.ok, false); assert.match(v.motivo, /"\.\."/)
  } finally { await w.deactivate(); await rm(raiz, { recursive: true, force: true }) }
})

test('config with BOM and unknown fields survives writes; unreadable files are never overwritten', async () => {
  const feita = JSON.stringify({ v: 1, idioma: 'pt-BR', usuario: 'Ana', baseDir: '', lados: LADOS, meuCampo: { x: 1 }, outro: 'texto' }, null, 2)
  const { raiz, cfg: dir, arq, w } = await ambiente('\uFEFF' + feita)
  try {
    const lida = await lerConfigDoDisco(dir); assert.deepEqual([lida.existe, lida.erro, lida.config.usuario], [true, undefined, 'Ana'])
    assert.deepEqual((await w.request('equipe.estado')).config.lados.map((l: { id: string }) => l.id), ['a'])
    for (const nome of ['Bia', 'Caio']) assert.equal((await w.request('equipe.config.gravar', { config: cfg({ usuario: nome }) })).ok, true)
    const depois = JSON.parse(await readFile(arq, 'utf8'))
    assert.deepEqual([depois.usuario, depois.meuCampo, depois.outro], ['Caio', { x: 1 }, 'texto'])
    assert.equal(JSON.parse(await readFile(arq + '.bak', 'utf8')).usuario, 'Bia')
    assert.ok(!(await readdir(dir)).some((n) => n.endsWith('.tmp')))
    for (const [i, ruim] of ['{ "usuario": "Ana", ', '[1, 2]', 'null', '"texto"'].entries()) {
      await writeFile(arq, ruim)
      const g = await w.request('equipe.config.gravar', { config: cfg({ usuario: 'Zé' }) })
      assert.equal(g.ok, false, ruim); assert.ok(g.erro.includes('nada foi gravado por cima') && g.erro.includes('.ilegivel') && g.erro.includes('Corrija'), g.erro)
      assert.equal(await readFile(arq, 'utf8'), ruim)
      const copias = (await readdir(dir)).filter((n) => n.includes('.ilegivel'))
      assert.equal(copias.length, i + 1)
    }
    await w.deactivate()
    const w2 = await mountWorker({ default: (orca: Parameters<typeof worker.default>[0]) => worker.iniciar(orca, undefined, { orcaJson: async () => ({ result: { bots: [] } }), listaAgentes: async () => [], vigia: false, casa: join(raiz, 'bots') }), deactivate: worker.deactivate }, { host: mockHost({}) })
    const e = await w2.request('equipe.estado'); assert.equal(e.configurado, false); assert.ok(e.aviso?.includes('não pôde ser lido'), e.aviso)
    await writeFile(arq, feita)
    assert.equal((await w2.request('equipe.config.gravar', { config: cfg({ usuario: 'Dora' }) })).ok, true)
    assert.equal(JSON.parse(await readFile(arq, 'utf8')).meuCampo.x, 1)
    await w2.deactivate()
    await writeFile(arq, '{{'); await assert.rejects(() => gravarConfig(limpaConfig({ idioma: 'pt-BR' }), dir), /nada foi gravado por cima/)
  } finally { await w.deactivate().catch(() => {}); await rm(raiz, { recursive: true, force: true }) }
})

test('disk errors are localized (EN and PT-BR) and OS-aware, and write validation catches real ACL denials', async () => {
  const erro = (code: string) => Object.assign(new Error(`${code}: raw system error`), { code })
  for (const [c, trecho] of [['EPERM', 'permissão'], ['EACCES', 'permissão'], ['ENOENT', 'não existe'], ['ENOSPC', 'espaço'], ['EROFS', 'somente leitura'], ['ENOTDIR', 'arquivo'], ['EBUSY', 'em uso']] as const) {
    const m = traduzErroDeDisco(erro(c), 'win32', 'pt-BR'); assert.ok(m?.includes(trecho), c + ': ' + m); assert.ok(!/operation not permitted|mkdir/.test(m!))
  }
  // English & non-Windows omit Windows-specific "Properties > Security" / "CON"
  const epermLinuxEn = traduzErroDeDisco(erro('EPERM'), 'linux', 'en')!
  assert.ok(epermLinuxEn.includes('No permission') && !epermLinuxEn.includes('Properties'), epermLinuxEn)
  const einvalLinuxEn = traduzErroDeDisco(erro('EINVAL'), 'linux', 'en')!
  assert.ok(einvalLinuxEn.includes('invalid') && !einvalLinuxEn.includes('CON'), einvalLinuxEn)
  assert.equal(traduzErroDeDisco(new Error('x'), 'win32', 'en'), null)
  assert.match(mensagemDeDisco(erro('EXOTIC'), 'linux', 'en'), /code EXOTIC/)
  assert.match(mensagemDeDisco(erro('EXOTICO'), 'win32', 'pt-BR'), /código EXOTICO/)

  definirConfig({ idioma: 'pt-BR' })
  const raiz = await mkTestDir('equipe-perm-'), visto: string[] = []
  try {
    await mkdir(join(raiz, 'existe'))
    const espia = async (d: string) => { visto.push(d) }
    assert.equal((await validarPasta(join(raiz, 'existe'), espia)).estado, 'existente')
    assert.equal((await validarPasta(join(raiz, 'existe', 'a', 'b'), espia)).estado, 'nova')
    assert.deepEqual(visto, [join(raiz, 'existe'), join(raiz, 'existe')])
    const negado = async () => { throw erro('EPERM') }
    for (const p of [join(raiz, 'existe'), join(raiz, 'existe', 'nova')]) {
      const r = await validarPasta(p, negado); assert.equal(r.ok, false, p); assert.ok(r.motivo?.includes('permissão') && !/EPERM|operation/.test(r.motivo!), r.motivo)
    }
    assert.equal((await existe(join(raiz, 'existe', 'nova'))), false)
    assert.deepEqual(await readdir(join(raiz, 'existe')), [])
    if (process.platform === 'win32') {
      const z = await validarPasta('Q:\\inexistente\\Equipe')
      if (!(await existe('Q:\\'))) assert.ok(z.motivo?.includes('não existe'), z.motivo)
    }
    await writeFile(join(raiz, 'arquivo'), 'x'); assert.match((await validarPasta(join(raiz, 'arquivo'))).motivo!, /não é uma pasta/)
    const trancada = join(raiz, 'trancada'); await mkdir(trancada)
    let trancou = false
    if (process.platform === 'win32') {
      try { execFileSync('icacls', [trancada, '/deny', '*S-1-1-0:(OI)(CI)(WD,AD)'], { stdio: 'ignore' }); trancou = true } catch { /* ignore */ }
    }
    if (trancou) {
      try {
        const r = await validarPasta(trancada); assert.equal(r.ok, false); assert.ok(r.motivo?.includes('permissão'), r.motivo)
        process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); definirConfig({ idioma: 'pt-BR', baseDir: trancada, lados: LADOS })
        await assert.rejects(() => prepararBase(), (e: Error) => e.message.includes('permissão') && !/EPERM|EACCES|operation/.test(e.message))
      } finally { try { execFileSync('icacls', [trancada, '/remove:d', '*S-1-1-0'], { stdio: 'ignore' }) } catch { /* ignore */ } }
    }
  } finally { definirConfig({}); await rm(raiz, { recursive: true, force: true }) }
})

test('prepararBase reports clearly when a file blocks a required subfolder', async () => {
  const raiz = await mkTestDir('equipe-arq-'), base = join(raiz, 'base')
  try {
    await mkdir(join(base, 'a'), { recursive: true }); await writeFile(join(base, 'a', 'personas'), 'file content')
    process.env.EQUIPE_CONFIG_DIR = join(raiz, 'cfg'); definirConfig({ idioma: 'pt-BR', baseDir: base, lados: LADOS })
    await assert.rejects(() => prepararBase(), /"a\/personas" existe, mas é um arquivo/)
    definirConfig({ idioma: 'en', baseDir: base, lados: LADOS })
    await assert.rejects(() => prepararBase(), /"a\/personas" exists, but is a file/)
  } finally { definirConfig({}); await rm(raiz, { recursive: true, force: true }) }
})

test('public packaging, docs, manifest, and zero PowerShell / zero Drive references in src/', async () => {
  const ler = (f: string) => readFile(join(process.cwd(), f), 'utf8')
  const [readme, readmePt, agents, license, manifestRaw, criarSrc] = await Promise.all([
    ler('README.md'), ler('README.pt-BR.md'), ler('AGENTS.md'), ler('LICENSE'), ler('orca-plugin.json'), ler('src/criar.ts')
  ])
  const man = JSON.parse(manifestRaw)
  assert.equal(man.id, 'team-panel')
  assert.equal(man.name, 'Team Panel')
  assert.equal(man.version, '1.2.0')
  assert.equal(man.license, 'MIT')
  assert.equal(man.publisher, undefined)
  assert.ok(!man.id.startsWith('orca-') && !man.name.startsWith('Orca'))
  assert.ok(license.includes('MIT License') && license.includes('Rafael Russo'))
  assert.ok(readme.includes('README.pt-BR.md') && readme.includes('chunks') && readme.includes('orca-ide'))
  assert.ok(readmePt.includes('README.md') && readmePt.includes('em pedaços') && readmePt.includes('orca-ide'))
  assert.ok(agents.includes('Work log format') && agents.includes('Status: in progress'))
  assert.ok(!/powershell/i.test(criarSrc) && !/\bexecFile\b/.test(criarSrc), 'src/criar.ts must not invoke PowerShell or execFile')

  // No internal "Drive" strings in src/ production files
  const srcFiles = (await readdir(join(process.cwd(), 'src'))).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))
  for (const f of srcFiles) {
    const content = await ler(join('src', f))
    assert.ok(!/\b(?:Google )?Drive\b/.test(content), `src/${f} still mentions Drive`)
  }

  // AGENTS.md English work-log example parses cleanly
  const { interpreta } = await import('./dados')
  const exemplo = agents.slice(agents.indexOf('# Task title'), agents.indexOf('(free-form body)'))
  const e = interpreta('a.md', exemplo)
  assert.deepEqual([e.titulo, e.aberto, e.agente, e.chamadoPor, e.projeto, e.chat, e.inicio], ['Task title', true, 'Kiro', 'Bia', 'my-project', 'orca_session_id:00000000-0000-4000-8000-000000000002', '2026-12-22 10:26'])
  assert.equal(interpreta('b.md', exemplo.replace('in progress', 'waiting (user)')).pergunta, 'text of the question (only when waiting)')
})

test('B2: seguro() enforces containment, rejects intermediate symlinks/junctions, and protects validarPasta/lerPainelSeguro/dados', async () => {
  const raiz = await mkTestDir('equipe-b2-')
  const base = join(raiz, 'base'), outside = join(raiz, 'outside')
  try {
    await mkdir(base, { recursive: true })
    await mkdir(outside, { recursive: true })
    await writeFile(join(outside, 'secret.md'), '# Secret\n\n- Status: in progress\n')
    await writeFile(join(outside, 'painel.json'), JSON.stringify({ v: 1, membros: { 'a/x': { nome: 'Leaked' } } }))

    // Traversal and absolute parts are rejected
    await assert.rejects(() => seguro(base, '../outside'))
    await assert.rejects(() => seguro(base, 'a/../outside'))
    await assert.rejects(() => seguro(base, '/etc/passwd'))
    await assert.rejects(() => seguro(base, 'C:\\Windows'))

    // Intermediate symlink/junction is detected even inside a single multi-segment string ('a/b')
    const linkType = process.platform === 'win32' ? 'junction' : 'dir'
    await symlink(outside, join(base, 'a'), linkType)
    await assert.rejects(() => seguro(base, 'a/b'))
    await assert.rejects(() => seguro(base, 'a', 'b'))

    // lerPainelSeguro with multi-segment pastas.dados walking through a junction fails instead of reading outside
    definirConfig({ idioma: 'en', baseDir: base, lados: LADOS, pastas: { dados: 'a/sub', painel: 'painel.json', retratos: 'retratos', extensao: '.img', imagens: '' } })
    const pRes = await lerPainelSeguro(base)
    assert.ok(pRes.erro, 'lerPainelSeguro must reject junction inside pastas.dados')
    assert.deepEqual({ ...pRes.valor }, {})

    // validarPasta rejects new folder whose nearest existing parent is a symlink/junction
    const vLink = await validarPasta(join(base, 'a', 'new-team'))
    assert.equal(vLink.ok, false)
    assert.ok(vLink.motivo?.toLowerCase().includes('link'), vLink.motivo)

    // dados.ts entrada/trabalhos reject symlinked diario directory
    await mkdir(join(base, 'a-side'), { recursive: true })
    await symlink(outside, join(base, 'a-side', 'diario'), linkType)
    definirConfig({ idioma: 'en', baseDir: base, lados: [{ id: 'a-side', nome: 'A', emoji: '', pistas: ['A'] }] })
    await assert.rejects(() => entrada('a-side', 'x', 'secret.md', base))
    const tr = await trabalhos(base, 'a-side', 'x')
    assert.equal(tr.incompleto, true)
    assert.deepEqual(tr.itens, [])
  } finally {
    definirConfig({})
    await rm(raiz, { recursive: true, force: true })
  }
})

test('B3: mascararCaminhos masks paths with spaces and // or \\/ UNC, and lerPainelSeguro masks raw paths', async () => {
  const cases = [
    ["open 'C:\\Users\\John Doe\\My Team\\equipe.md'", 'John Doe'],
    ['open "/Users/John Doe/My Team/equipe.md"', 'John Doe'],
    ["open '\\\\my-server\\My Share\\secret folder\\file.md'", 'my-server'],
    ["open '//my-server/share/secret.md'", 'my-server'],
    ["open '\\/my-server/share/secret.md'", 'my-server'],
    ['failed //corp-host/share/data.json now', 'corp-host'],
    ['failed \\/corp-host/share/data.json now', 'corp-host']
  ] as const
  for (const [input, secret] of cases) {
    const out = mascararCaminhos(input)
    assert.ok(!out.includes(secret) && !out.includes('secret') && !out.includes('My Team') && !out.includes('My Share'), `${input} -> ${out}`)
  }

  // lerPainelSeguro never exposes raw local paths when reading fails
  const raiz = await mkTestDir('equipe-b3-'), base = join(raiz, 'My Team Dir')
  try {
    await mkdir(join(base, '.equipe'), { recursive: true })
    await writeFile(join(base, '.equipe', 'painel.json'), '{ invalid json')
    definirConfig({ idioma: 'en', baseDir: base, lados: LADOS })
    const res = await lerPainelSeguro(base)
    assert.ok(res.erro && !res.erro.includes('My Team Dir') && !res.erro.includes(raiz), res.erro)
  } finally {
    definirConfig({})
    await rm(raiz, { recursive: true, force: true })
  }
})
