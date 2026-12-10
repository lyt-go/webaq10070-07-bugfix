import type { EntryRow } from '@/data/types'
import { productionConfigs } from './config'

/**
 * 部署验证「选择生产配置依据 → 核对同批产物」的跨模块计算。
 * 关联依据（按可信度叠加）：
 * 1. 配置值直接引用产物路径（如 BUILD_TARGET=/dist/js/app.xxx.js）；
 * 2. 备注/稿件标识互相引用（CNFG-0001 ↔ ARTF-0001）；
 * 3. 稿件编号尾号同批（CNFG-0003 ↔ ARTF-0003）。
 */

export const PRODUCTION_ENVS = ['生产环境', '全环境'] as const

export function isProductionConfig(row: EntryRow): boolean {
  return PRODUCTION_ENVS.includes(String(row['生效环境'] ?? '') as (typeof PRODUCTION_ENVS)[number])
}

/** 部署验证中实际可用的配置：生产/全环境且状态为已确认。 */
export function availableProductionConfigs(configRows: EntryRow[]): EntryRow[] {
  return productionConfigs(configRows)
    .filter((row) => String(row.status ?? '') === '已确认')
    .sort((a, b) => Number(a.id) - Number(b.id))
}

export function productionConfigChoices(configRows: EntryRow[]): EntryRow[] {
  return productionConfigs(configRows).sort((a, b) => Number(a.id) - Number(b.id))
}

function refSuffix(value: unknown, prefix: string): string | null {
  const text = String(value ?? '')
  const match = text.match(new RegExp(`${prefix}-(\\d{4})`))
  return match ? match[1] : null
}

export function artifactLinkedToConfig(artifact: EntryRow, config: EntryRow): boolean {
  const configValue = String(config['配置值'] ?? '').trim()
  const artifactPath = String(artifact['产物路径'] ?? '').trim()
  if (configValue && artifactPath && (configValue.includes(artifactPath) || artifactPath.includes(configValue))) {
    return true
  }
  const configTag = String(config['稿件标识'] ?? '').trim()
  const artifactTag = String(artifact['稿件标识'] ?? '').trim()
  const configNote = String(config['备注'] ?? '')
  const artifactNote = String(artifact['备注'] ?? '')
  if (artifactTag && configNote.includes(artifactTag)) return true
  if (configTag && artifactNote.includes(configTag)) return true
  const configBatch = refSuffix(configTag, 'CNFG')
  const artifactBatch = refSuffix(artifactTag, 'ARTF')
  if (configBatch && artifactBatch && configBatch === artifactBatch) return true
  return false
}

export function linkedArtifactsForConfig(config: EntryRow | null, artifactRows: EntryRow[]): EntryRow[] {
  if (!config) return []
  return artifactRows
    .filter((artifact) => artifactLinkedToConfig(artifact, config))
    .sort((a, b) => Number(a.id) - Number(b.id))
}

/**
 * 同批已经登记的产物台账：全部产物记录都属于本次构建溯源批次，
 * 与所选依据直接关联的排在前面并打标。
 */
export function sameBatchArtifacts(artifactRows: EntryRow[], config: EntryRow | null): EntryRow[] {
  const linkedIds = new Set(linkedArtifactsForConfig(config, artifactRows).map((row) => Number(row.id)))
  return [...artifactRows].sort((a, b) => {
    const la = linkedIds.has(Number(a.id)) ? 0 : 1
    const lb = linkedIds.has(Number(b.id)) ? 0 : 1
    return la - lb || Number(a.id) - Number(b.id)
  })
}

export function configAvailability(row: EntryRow): 'available' | 'withdrawn' | 'pending' {
  const status = String(row.status ?? '')
  if (status === '已确认') return 'available'
  if (status === '已撤回') return 'withdrawn'
  return 'pending'
}
