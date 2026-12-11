import { emptyFlow, type ReportFlow } from '@/domain/review-flow'

/**
 * 报告轮次审读流转的本地持久化。
 * 与业务条目存储（risk-report-desk:entries）和证据包存储（risk-report-desk:dossiers）
 * 分开，但由 actions 层负责把状态回写到报告编辑条目与证据包副本。
 */
const STORAGE_KEY = 'risk-report-desk:review-flow:v1'

type FlowMap = Record<string, ReportFlow>

function isValidFlow(value: unknown): value is ReportFlow {
  if (!value || typeof value !== 'object') return false
  const flow = value as Partial<ReportFlow>
  return typeof flow.report === 'string'
    && Array.isArray(flow.rounds)
    && Array.isArray(flow.corrections)
    && Array.isArray(flow.todos)
    && Array.isArray(flow.attempts)
    && Number.isSafeInteger(flow.seq)
}

function readMap(): FlowMap {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: FlowMap = {}
    for (const [report, flow] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidFlow(flow)) result[report] = flow
    }
    return result
  } catch {
    return {}
  }
}

let cache: FlowMap | null = null
const listeners = new Set<() => void>()

function map(): FlowMap {
  if (cache === null) cache = readMap()
  return cache
}

export function getFlow(report: string): ReportFlow {
  return map()[report] ?? emptyFlow(report)
}

export function getAllFlows(): FlowMap {
  return map()
}

export function persistFlow(flow: ReportFlow): void {
  const nextMap = { ...map(), [flow.report]: flow }
  cache = nextMap
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextMap))
  }
  listeners.forEach(listener => listener())
}

export function resetFlow(report: string): ReportFlow {
  const nextMap = { ...map() }
  delete nextMap[report]
  cache = nextMap
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextMap))
  }
  listeners.forEach(listener => listener())
  return emptyFlow(report)
}

export function subscribeFlow(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function reviewFlowStorageKey(): string {
  return STORAGE_KEY
}
