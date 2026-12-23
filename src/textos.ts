// Dynamic facade over src/i18n.ts bound to the active worker locale (configAtual().idioma + ideLocale).
import { localeAtual } from './config'
import { modeloEquipe as _modeloEquipe, modeloLeiame as _modeloLeiame, t, type Locale } from './i18n'

export const T = {
  get semBase() { return t(localeAtual()).semBase },
  get pastaVazia() { return t(localeAtual()).pastaVazia },
  get pastaSemPermissao() { return t(localeAtual()).pastaSemPermissao },
  get pastaNaoEhPasta() { return t(localeAtual()).pastaNaoEhPasta },
  get pastaLink() { return t(localeAtual()).pastaLink },
  get pastaNaoAcessa() { return t(localeAtual()).pastaNaoAcessa },
  get ladoIdInvalido() { return t(localeAtual()).ladoIdInvalido },
  get ladoRepetido() { return t(localeAtual()).ladoRepetido },
  get ladoNomeVazio() { return t(localeAtual()).ladoNomeVazio },
  ladosDemais: (max: number) => t(localeAtual()).ladosDemais(max),
  get configNaoGravou() { return t(localeAtual()).configNaoGravou },
  get orcaNaoRespondeu() { return t(localeAtual()).orcaNaoRespondeu },
  get pastaPreparada() { return t(localeAtual()).pastaPreparada },
  baseSumiu: (base: string) => t(localeAtual()).baseSumiu(base)
}

export const modeloEquipe = (nomeDoLado: string, grupo: string, locale: Locale = localeAtual()): string => _modeloEquipe(nomeDoLado, grupo, locale)
export const modeloLeiame = (nomeDoLado: string, locale: Locale = localeAtual()): string => _modeloLeiame(nomeDoLado, locale)
