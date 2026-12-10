import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
//
// 多窗口/多标签页办理链的关键约束：
// 1. 每次写入都以 localStorage 中的「最新整份文档」为基底做读-改-写，
//    不能用某个窗口启动时缓存的旧整表覆盖其他模块/其他窗口刚提交的结果；
// 2. 每条记录带单调递增的 `_rev` 乐观版本号，界面提交时带上渲染快照里的
//    版本，服务端在落盘前比对，晚到的旧提交会被拒绝而不是覆盖新状态；
// 3. 监听 storage 事件，把其他窗口的提交同步进本窗口缓存并通知订阅者，
//    页面据此原地刷新，不需要整页重载、也不会重新请求启动脚本。
const STORAGE_KEY = 'build-trace-desk:entries'
export const REV_FIELD = '_rev'

export type StoreChangeReason = 'write' | 'storage' | 'reset'
export type StoreChangeEvent = { key: string | '*'; reason: StoreChangeReason; at: number }
export type StoreListener = (event: StoreChangeEvent) => void

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function rowRev(row: EntryRow | undefined | null): number {
  if (!row) return 0
  const rev = Number(row[REV_FIELD])
  return Number.isFinite(rev) && rev > 0 ? Math.floor(rev) : 0
}

function seedDocument(): Record<string, EntryRow[]> {
  return clone(SEED_ROWS)
}

function parseDocument(raw: string): Record<string, EntryRow[]> | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed
  } catch {
    return null
  }
}

// 从 localStorage 读取最新文档；缺失/损坏时回退并播种示例数据。
function readStorageDocument(): Record<string, EntryRow[]> {
  const fallback = seedDocument()
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  const parsed = parseDocument(raw)
  if (!parsed) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  // 以种子为底合并，保证新增模块/字段在旧存档里也有默认结构。
  return { ...fallback, ...parsed }
}

let cache: Record<string, EntryRow[]> | null = null
const listeners = new Set<StoreListener>()

function emit(event: StoreChangeEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event)
    } catch {
      // 单个订阅者出错不影响数据层与其他订阅者
    }
  }
}

function writeStorageDocument(doc: Record<string, EntryRow[]>): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(doc))
  }
}

// 拿到当前窗口缓存的文档（首次访问时从 localStorage 播种）。
export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorageDocument()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

// 始终从 localStorage 重新读取最新文档，供写操作做读-改-写基底。
export function freshDocument(): Record<string, EntryRow[]> {
  const doc = readStorageDocument()
  cache = doc
  return doc
}

export function freshRows(key: string): EntryRow[] {
  return freshDocument()[key] ?? []
}

// 订阅数据变化（本窗口写入与其他窗口 storage 事件都会触发）。
export function subscribeStore(listener: StoreListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// 整模块替换：仍以最新整份文档为基底，避免用旧缓存抹掉其他模块的提交。
export function saveRows(key: string, rows: EntryRow[]): void {
  const doc = freshDocument()
  const next: Record<string, EntryRow[]> = { ...doc, [key]: rows }
  cache = next
  writeStorageDocument(next)
  emit({ key, reason: 'write', at: Date.now() })
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

export type RowUpdateResult =
  | { ok: true; row: EntryRow; rev: number }
  | { ok: false; conflict: boolean; message: string; current?: EntryRow }

/**
 * 在最新文档上更新单条记录。
 *
 * - `expectedRev` 是界面渲染该记录时的 `_rev`；与落盘前的最新版本不一致时
 *   判定为晚到的旧提交，拒绝写入（返回 conflict），调用方应出示回执并刷新。
 * - `guard` 可在最新行上执行业务状态规则，返回非空字符串即拒绝写入。
 * - 任何失败都不会触碰 localStorage，因此另一笔已完成的确认不会被拖累。
 */
export function updateRow(
  key: string,
  id: number,
  patch: (row: EntryRow) => EntryRow,
  options: { expectedRev?: number; guard?: (row: EntryRow, doc: Record<string, EntryRow[]>) => string | null } = {},
): RowUpdateResult {
  const doc = freshDocument()
  const rows = doc[key] ?? []
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, conflict: false, message: `没有找到编号为 ${id} 的记录` }
  }
  const current = rows[index]
  const currentRev = rowRev(current)

  if (options.expectedRev !== undefined && options.expectedRev !== currentRev) {
    return {
      ok: false,
      conflict: true,
      current,
      message: `记录 #${id} 已在其他窗口被更新（当前状态「${String(current.status ?? '')}」），本次提交基于旧版本，已按冲突处理拒绝；请核对处理回执与最新列表后再操作`,
    }
  }

  if (options.guard) {
    const guardMessage = options.guard(current, doc)
    if (guardMessage) {
      return { ok: false, conflict: true, current, message: guardMessage }
    }
  }

  const updated = patch(current)
  updated[REV_FIELD] = currentRev + 1
  const nextRows = [...rows]
  nextRows[index] = updated
  const nextDoc: Record<string, EntryRow[]> = { ...doc, [key]: nextRows }
  cache = nextDoc
  writeStorageDocument(nextDoc)
  emit({ key, reason: 'write', at: Date.now() })
  return { ok: true, row: updated, rev: currentRev + 1 }
}

// 其他窗口写入同一个 localStorage 键时，本窗口缓存可能已过期：
// 重新读取并通知订阅者原地刷新（不触发页面重载）。
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    cache = readStorageDocument()
    emit({ key: '*', reason: 'storage', at: Date.now() })
  })
}
