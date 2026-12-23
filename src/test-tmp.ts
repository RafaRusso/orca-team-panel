// Cross-platform temp directory helper for tests.
// On macOS (darwin), os.tmpdir() lives under /var/folders (/private/var), which caminhoBaseValido
// intentionally rejects as a system directory. Creates an isolated folder under homedir() on darwin instead.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

export async function mkTestDir(prefix: string): Promise<string> {
  if (process.platform === 'darwin') {
    const root = join(homedir(), '.orca-team-panel-test-tmp')
    await mkdir(root, { recursive: true })
    return mkdtemp(join(root, prefix))
  }
  return mkdtemp(join(tmpdir(), prefix))
}
