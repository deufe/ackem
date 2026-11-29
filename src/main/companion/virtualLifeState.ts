// [companion/virtualLifeState] — 虚拟生活状态的持久化
//
// 只做三件事：读、按时间轮换、落盘。轮换规则在 prompt/virtualLife 里（纯函数）。
// 落盘复用 utils/atomicJson（原子写 + 备份 + 损坏恢复），避免写一半损坏导致状态丢失。

import { join } from 'node:path'
import { atomicWriteJson, readJsonWithRecovery } from '../utils/atomicJson'
import { resolveVirtualLifeState, type VirtualLifeState } from '../prompt/virtualLife'
import { createLogger } from '../logger'

const log = createLogger('virtual-life')

function statePath(dataRoot: string): string {
  return join(dataRoot, 'companion', 'virtual-life.json')
}

export function loadVirtualLifeState(dataRoot: string): VirtualLifeState | null {
  const { data } = readJsonWithRecovery<VirtualLifeState>(statePath(dataRoot))
  if (!data || typeof data !== 'object') return null
  if (!data.place || !data.activity || !data.band || !data.since) return null
  return data
}

/**
 * 取当前虚拟生活状态：同段保持，跨段且已停留足够久才轮换。
 * 只有状态变化时才写盘，避免每轮对话都产生 I/O。
 */
export function ensureVirtualLifeState(dataRoot: string, now: Date = new Date()): VirtualLifeState {
  const prev = loadVirtualLifeState(dataRoot)
  const { state, changed } = resolveVirtualLifeState(prev, now)
  if (!prev || changed) {
    try {
      atomicWriteJson(statePath(dataRoot), state)
    } catch (e) {
      log.warn('virtual life state save failed', { error: e instanceof Error ? e.message : String(e) })
    }
  }
  return state
}
