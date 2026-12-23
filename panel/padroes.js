// Valores padrão do painel (tela), num lugar só. Os do worker estão em src/padroes.ts.
export const PADROES = {
  /** A tela relê o quadro a cada tanto (ms). O worker só consulta o Orca a cada TEMPOS.leituraOrca (src/padroes.ts). */
  leituraTelaMs: 4000,
  /** How long the panel waits for the worker to read the board (ms). The bridge allows at most 120000; the default is 30000. */
  quadroTimeoutMs: 120_000,
  /** Conversa de agente parado: só confere de novo depois deste tempo (ms). */
  conversaParadaMs: 12_000,
  /** Quantas cores de bot (c0..c7 em equipe.css) antes de repetir. */
  cores: 8,
  /** Quanto tempo a mensagem curta no topo fica visível (ms). */
  recadoMs: 8000,
  /** Foto enviada: limite do arquivo escolhido (bytes) e da Data URL que vai ao worker (caracteres). */
  fotoMaxBytes: 15_000_000, fotoDataUrlMax: 16_000,
  /** Imagem grande (acima do limite da ponte) chega em pedaços e é reduzida aqui, no navegador, até este lado em pixels. */
  fotoGrandeLado: 160
}
