import type { EntryRow } from '@/data/types'
import { hasReportContent } from './content'

export const evidenceKinds = {
  indicator: { label: '指标采集', title: '指标名称', detail: '当前数值' },
  alert: { label: '预警信号', title: '指标名称', detail: '当前状态' },
  measure: { label: '处置措施', title: '措施内容', detail: '执行期限' },
  review: { label: '复核结论', title: '复核意见', detail: '复核日期' },
  stress: { label: '压力测试', title: '测试场景', detail: '模拟结果' },
  history: { label: '历史追溯', title: '追溯期间', detail: '数据快照' },
  track: { label: '跟踪整改', title: '整改事项', detail: '当前进展' },
  handover: { label: '任务交接', title: '接手分析师', detail: '交接编号' },
} as const

export type EvidenceKind = keyof typeof evidenceKinds
export type Section = {
  id: string
  kind: EvidenceKind
  source: number
  title: string
  body: string
  audience: 'public' | 'review'
  decision: 'pending' | 'accepted' | 'returned'
  /** 按轮次受理时回写的轮次/区段/实收回执关联。 */
  roundNo?: number
  segment?: 'east' | 'west'
  receiptId?: string
}
export type EditionBasis = {
  roundNo: number
  approvalId: string
  signOffIds: string[]
  intakeIds: string[]
  approvedAt: string
}
export type Edition = {
  number: number
  sections: Section[]
  state: 'issued' | 'archived'
  /** 区段副本：东段 / 西段 / 全件；旧版通用副本不带此字段。 */
  segment?: 'east' | 'west' | 'all'
  /** 签发所依据的本轮核准与签收/实收记录。 */
  basis?: EditionBasis
  /** 到达该副本的更正记录 id（原快照内容不被改写）。 */
  correctionIds?: string[]
  issuedAt?: string
}
export type Dossier = { sectionList: Section[]; editions: Edition[]; sequence: number }
const key = 'risk-report-desk:dossiers'

function readRecords(): Record<string, Dossier> {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (records && typeof records === 'object' && !Array.isArray(records)) return records as Record<string, Dossier>
  } catch {
    // Unreadable storage is handled as an empty collection.
  }
  return {}
}

export function readDossier(report: string): Dossier {
  const records = readRecords()
  const dossier = Object.prototype.hasOwnProperty.call(records, report) ? records[report] : undefined
  if (dossier && Array.isArray(dossier.sectionList) && Array.isArray(dossier.editions) && Number.isSafeInteger(dossier.sequence)) return dossier
  return { sectionList: [], editions: [], sequence: 0 }
}

export function saveDossier(report: string, dossier: Dossier): void {
  const records = readRecords()
  Object.defineProperty(records, report, { value: dossier, enumerable: true, configurable: true })
  localStorage.setItem(key, JSON.stringify(records))
}

export function addEvidence(dossier: Dossier, kind: EvidenceKind, row: EntryRow, body: string, audience: Section['audience']): Dossier {
  if (!hasReportContent(body, 'review')) throw new Error('证据说明需要可见正文。')
  const fields = evidenceKinds[kind]
  const section = {
    id: crypto.randomUUID(), kind, source: Number(row.id), title: String(row[fields.title] || `记录 ${row.id}`),
    body, audience, decision: 'pending' as const,
  }
  return { ...dossier, sectionList: [...dossier.sectionList, section] }
}

export function eligibleSections(dossier: Dossier): Section[] {
  return dossier.sectionList.filter(section => section.decision === 'accepted' && section.audience === 'public' && hasReportContent(section.body, 'public'))
}

export function issueEdition(dossier: Dossier): Dossier {
  const sections = eligibleSections(dossier)
  if (!sections.length) throw new Error('没有可签发的公开证据。')
  const number = dossier.sequence + 1
  const edition: Edition = { number, sections: sections.map(section => ({ ...section })), state: 'issued' }
  return { ...dossier, sequence: number, editions: [...dossier.editions, edition] }
}

export function archiveEdition(dossier: Dossier, number: number): Dossier {
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number ? { ...edition, state: 'archived' } : edition),
  }
}

export type SegmentEditionParams = {
  segment: 'east' | 'west' | 'all'
  sections: Section[]
  basis: EditionBasis
  issuedAt?: string
}

/**
 * 按本轮区段核准依据签发区段公开副本。
 * 副本在签发时对证据条目做快照，之后的更正只挂 correctionIds，不改写原副本。
 */
export function issueSegmentEdition(dossier: Dossier, params: SegmentEditionParams): { dossier: Dossier; edition: Edition } {
  if (!params.sections.length) throw new Error('该区段没有可编入副本的本轮证据。')
  const number = dossier.sequence + 1
  const edition: Edition = {
    number,
    sections: params.sections.map(section => ({ ...section })),
    state: 'issued',
    segment: params.segment,
    basis: params.basis,
    correctionIds: [],
    issuedAt: params.issuedAt ?? new Date().toISOString(),
  }
  return {
    dossier: { ...dossier, sequence: number, editions: [...dossier.editions, edition] },
    edition,
  }
}

/** 把更正追办挂到已实际出具的副本上；原副本 sections 快照保持不变。 */
export function attachEditionCorrection(dossier: Dossier, number: number, correctionId: string): Dossier {
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number
      ? { ...edition, correctionIds: Array.from(new Set([...(edition.correctionIds ?? []), correctionId])) }
      : edition),
  }
}

export function findIssuedSegmentEdition(dossier: Dossier, segment: 'east' | 'west'): Edition | undefined {
  return dossier.editions
    .filter(edition => edition.state === 'issued' && (edition.segment === segment || edition.segment === 'all'))
    .sort((a, b) => b.number - a.number)[0]
}
