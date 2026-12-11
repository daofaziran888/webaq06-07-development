import {
  activeRound,
  approveFromRound,
  completeTodo,
  deriveReportStatus,
  issueGate,
  registerCorrection,
  registerIntake,
  registerIntakeBatch,
  recordIssueAttempt,
  resignFromTodo,
  signIndicatorSheet,
  submitRound,
  withdrawRound,
  type Approval,
  type CorrectionInput,
  type IntakeBatchInput,
  type IntakeInput,
  type ReportFlow,
  type SegmentId,
  type SignOffInput,
  type SubmitInput,
  type WithdrawInput,
} from '@/domain/review-flow'
import { listRows, saveRows } from '@/data/local-store'
import {
  attachEditionCorrection,
  findIssuedSegmentEdition,
  readDossier,
  saveDossier,
  issueSegmentEdition,
  type Section,
} from '@/dossier/records'
import { getFlow, persistFlow, resetFlow } from './store'

export interface ActionOutcome {
  ok: boolean
  message: string
  duplicated?: boolean
}

function outcome(result: { ok: boolean; message: string; duplicated?: boolean }): ActionOutcome {
  return { ok: result.ok, message: result.message, duplicated: result.duplicated }
}

/** 把流转状态回写到报告编辑条目：状态随实际受理/核准流转，待办摘要也落在行上。 */
export function syncReportRow(flow: ReportFlow): void {
  const rows = listRows('report')
  const index = rows.findIndex(row => String(row['报告编号'] ?? '') === flow.report)
  if (index < 0) return
  const row = rows[index]
  const status = deriveReportStatus(flow)
  const round = activeRound(flow) ?? flow.rounds[flow.rounds.length - 1]
  const openTodos = flow.todos.filter(todo => todo.status === 'open')
  const east = round ? round.intakes.filter(item => item.segment === 'east') : []
  const west = round ? round.intakes.filter(item => item.segment === 'west') : []
  const eastApproved = round?.approvals.some(a => a.scope === 'east' || a.scope === 'all')
  const westApproved = round?.approvals.some(a => a.scope === 'west' || a.scope === 'all')
  const nextRow = {
    ...row,
    ...(status ? { status } : {}),
    pending: status === '待审读' || status === '已撤回',
    abnormal: status === '已撤回' ? true : row.abnormal,
    当前轮次: round ? `第${round.no}轮` : '',
    东段受理: eastApproved ? '东段已核准' : east.length ? '东段已实收待核准' : '东段本轮未实收',
    西段受理: westApproved ? '西段已核准' : west.length ? '西段已实收待核准' : '西段本轮未实收',
    流程待办: openTodos.map(todo => todo.title).join('；'),
  }
  const nextRows = [...rows]
  nextRows[index] = nextRow
  saveRows('report', nextRows)
}

function commit(flow: ReportFlow): void {
  persistFlow(flow)
  syncReportRow(flow)
}

export function loadReportFlow(report: string): ReportFlow {
  return getFlow(report)
}

export function resetReportFlow(report: string): ActionOutcome {
  const flow = resetFlow(report)
  syncReportRow(flow)
  return { ok: true, message: `${report} 的轮次流转记录已重置。` }
}

/** 报告编辑「送交审读」；撤回后同一入口承担「重送」。 */
export function submitReportReview(report: string, input: SubmitInput = {}): ActionOutcome {
  const result = submitRound(getFlow(report), report, input)
  if (result.ok) commit(result.flow)
  return outcome(result)
}

export function withdrawReportRound(report: string, input: WithdrawInput = {}): ActionOutcome {
  const result = withdrawRound(getFlow(report), input)
  if (result.ok) commit(result.flow)
  return outcome(result)
}

/** 证据包「实收补件」：按本轮 + 区段记回执，重复来件只记一次。 */
export function receiveRoundIntake(report: string, input: IntakeInput): ActionOutcome {
  const result = registerIntake(getFlow(report), input)
  if (result.ok && !result.duplicated) {
    commit(result.flow)
    mirrorSection(report, result.data!.receipt)
  } else if (result.ok) {
    // 幂等命中也刷新一次行内摘要（通常无变化）。
    syncReportRow(getFlow(report))
  }
  return outcome(result)
}

/** 把实收回执镜像成证据包复核材料条目（带轮次/区段标签，不参与旧版无闸门签发）。 */
function mirrorSection(report: string, receipt: import('@/domain/review-flow').IntakeReceipt): void {
  const dossier = readDossier(report)
  if (dossier.sectionList.some(section => section.receiptId === receipt.id)) return
  const section: Section = {
    id: `round-${receipt.id}`,
    kind: receipt.evidenceKind,
    source: receipt.sourceId,
    title: receipt.itemTitle,
    body: receipt.quoteHtml ?? '',
    audience: receipt.audience,
    decision: 'pending',
    roundNo: receipt.roundNo,
    segment: receipt.segment,
    receiptId: receipt.id,
  }
  saveDossier(report, { ...dossier, sectionList: [...dossier.sectionList, section] })
}

/** 报告来件登记 JSON 入口的整批轮次实收（同一 carrier 本轮只记一次）。 */
export function registerRoundIntakeBatch(report: string, input: IntakeBatchInput): ActionOutcome & { receipts?: number } {
  const result = registerIntakeBatch(getFlow(report), input)
  if (!result.ok) return outcome(result)
  if (!result.duplicated) {
    commit(result.flow)
    for (const receipt of result.data!.receipts) mirrorSection(report, receipt)
  }
  return { ok: true, message: result.message, duplicated: result.duplicated, receipts: result.data?.receipts.length }
}

export function signReportSheet(report: string, input: SignOffInput = {}): ActionOutcome {
  const result = signIndicatorSheet(getFlow(report), input)
  if (result.ok && !result.duplicated) commit(result.flow)
  return outcome(result)
}

export function approveReportSegment(report: string, segment: SegmentId, input: Omit<Parameters<typeof approveFromRound>[1], 'scope' | 'segment'> = {}): ActionOutcome {
  const result = approveFromRound(getFlow(report), { ...input, scope: segment })
  if (result.ok && !result.duplicated) commit(result.flow)
  return outcome(result)
}

export function approveReportAll(report: string, input: Omit<Parameters<typeof approveFromRound>[1], 'scope'> = {}): ActionOutcome {
  const result = approveFromRound(getFlow(report), { ...input, scope: 'all' })
  if (result.ok && !result.duplicated) commit(result.flow)
  return outcome(result)
}

function snapshotSections(flow: ReportFlow, roundNo: number, segment: SegmentId | 'all'): Section[] {
  const round = flow.rounds.find(item => item.no === roundNo)
  if (!round) return []
  const receipts = round.intakes.filter(item => segment === 'all' || item.segment === segment)
  return receipts.map(receipt => ({
    id: `round-${receipt.id}`,
    kind: receipt.evidenceKind,
    source: receipt.sourceId,
    title: receipt.itemTitle,
    body: receipt.quoteHtml ?? '',
    audience: receipt.audience,
    decision: 'accepted' as const,
    roundNo: receipt.roundNo,
    segment: receipt.segment,
    receiptId: receipt.id,
  }))
}

export interface IssueCopyOutcome extends ActionOutcome {
  editionNumber?: number
  segment?: SegmentId | 'all'
}

/**
 * 证据包签发入口：先过本轮核准闸门，再从本轮实收快照生成区段副本。
 * 无论成败都记录一次签发尝试，供交班/接班人追溯。
 */
export function issueSegmentCopy(report: string, segment: SegmentId | 'all'): IssueCopyOutcome {
  const flow = getFlow(report)
  const gate = issueGate(flow, segment)
  if (!gate.allowed || !gate.round || !gate.approval) {
    const message = gate.blockers.join(' ') || '当前不满足签发条件。'
    const withAttempt = recordIssueAttempt(flow, {
      report, roundNo: gate.round?.no ?? flow.rounds.at(-1)?.no ?? 0, segment, ok: false, message,
    })
    persistFlow(withAttempt)
    return { ok: false, message, segment }
  }
  const round = gate.round
  const approval: Approval = gate.approval
  const sections = snapshotSections(flow, round.no, segment)
  if (!sections.length) {
    const message = '核准依据在，但本轮没有可编入副本的实收证据。'
    persistFlow(recordIssueAttempt(flow, { report, roundNo: round.no, segment, ok: false, message }))
    return { ok: false, message, segment }
  }
  const dossier = readDossier(report)
  const { dossier: nextDossier, edition } = issueSegmentEdition(dossier, {
    segment,
    sections,
    basis: {
      roundNo: round.no,
      approvalId: approval.id,
      signOffIds: approval.basis.signOffIds,
      intakeIds: approval.basis.intakeIds,
      approvedAt: approval.at,
    },
  })
  saveDossier(report, nextDossier)
  const withAttempt = recordIssueAttempt(flow, {
    report, roundNo: round.no, segment, ok: true,
    message: `第 ${edition.number} 版${segment === 'all' ? '全件' : segment === 'east' ? '东段' : '西段'}公开副本已签发。`,
    editionNumber: edition.number,
  })
  persistFlow(withAttempt)
  return {
    ok: true,
    message: `第 ${edition.number} 版${segment === 'all' ? '全件' : segment === 'east' ? '东段' : '西段'}公开副本已签发，核准依据为第 ${round.no} 轮核准（${approval.no}）。`,
    editionNumber: edition.number,
    segment,
  }
}

/** 收到首轮东段指标签收更正：按副本是否已实际出具分流到追办或本轮补签。 */
export function receiveSignoffCorrection(report: string, input: CorrectionInput): ActionOutcome & { branch?: string; editionNumber?: number } {
  const dossier = readDossier(report)
  const refs = dossier.editions.map(edition => ({ number: edition.number, segment: edition.segment }))
  const result = registerCorrection(getFlow(report), input, refs)
  if (!result.ok || !result.data) return outcome(result)
  persistFlow(result.flow)
  syncReportRow(result.flow)
  if (result.data.correction.branch === 'edition_chase' && result.data.editionNumber !== undefined) {
    const linked = attachEditionCorrection(dossier, result.data.editionNumber, result.data.correction.id)
    saveDossier(report, linked)
  }
  return {
    ok: true,
    message: result.message,
    duplicated: result.duplicated,
    branch: result.data.correction.branch,
    editionNumber: result.data.editionNumber,
  }
}

export function resignTodo(report: string, todoId: string, input: SignOffInput = {}): ActionOutcome {
  const result = resignFromTodo(getFlow(report), todoId, input)
  if (result.ok) commit(result.flow)
  return outcome(result)
}

export function completeFlowTodo(report: string, todoId: string): ActionOutcome {
  const result = completeTodo(getFlow(report), todoId)
  if (result.ok) commit(result.flow)
  return outcome(result)
}

/**
 * 报告编辑工作台行内动作的统一入口（供 local-service 委托）。
 * 让旧的「核准报告 / 送交审读 / 申请撤回」按钮也遵守按轮次受理与区段核准闸门。
 */
export function runReportRowAction(reportNo: string, action: string): ActionOutcome {
  switch (action) {
    case '送交审读':
      return submitReportReview(reportNo)
    case '申请撤回':
      return withdrawReportRound(reportNo, { note: '报告编辑在工作台发起撤回。' })
    case '核准报告':
      return approveReportAll(reportNo)
    default:
      return { ok: false, message: `报告流转台没有登记「${action}」这个动作。` }
  }
}

/** 供视图查询某区段在证据包的实际已签发副本（更正分支提示用）。 */
export function currentIssuedEdition(report: string, segment: SegmentId) {
  return findIssuedSegmentEdition(readDossier(report), segment)
}
