/**
 * 报告送审 / 撤回 / 重送的按轮次受理引擎（纯领域逻辑，不落盘）。
 *
 * 业务主线（REPO-0001 东西两段供电报告）：
 *  1. 经办人在报告编辑送交审读 → 产生第 1 轮，留下送审回执（引文与重点保留标记）。
 *  2. 首轮审读员签收一张东西两段共用的指标签收单。
 *  3. 首轮撤回：轮次封存，首轮一切回执仍可查，但不能代替新一轮的本轮实收。
 *  4. 重送产生第 2 轮；撤回后核实的措施补件只证明东段恢复，西段本轮仍须补做。
 *  5. 本轮实收按「轮次 + 区段」记实收回执，同一来件本轮重复提交只记一次。
 *  6. 核准按区段放行：东段齐证可单独核准（整份报告仍待审），两段齐证才能核准全件。
 *  7. 证据包签发入口只认本轮区段核准依据；只有实收回执不能签出东段副本。
 *  8. 首轮东段指标签收被更正撤回时：
 *       - 东段副本已实际出具 → 从该副本追办更正，原副本快照原样可查；
 *       - 东段仅实收未签发 → 更正回到本轮补签待办，实收回执仍可续查。
 */
import type { EvidenceKind } from '@/dossier/records'

export type SegmentId = 'east' | 'west'

export const SEGMENT_LABELS: Record<SegmentId, string> = {
  east: '东段',
  west: '西段',
}

export const ALL_SEGMENTS: SegmentId[] = ['east', 'west']

export type RoundState = 'in_review' | 'withdrawn' | 'approved'
export type SegmentState = 'none' | 'received' | 'approved'

export const ROUND_STATE_LABELS: Record<RoundState, string> = {
  in_review: '审读中（本轮）',
  withdrawn: '已撤回',
  approved: '全件已核准',
}

export const SEGMENT_STATE_LABELS: Record<SegmentState, string> = {
  none: '本轮未受理',
  received: '已实收·待核准',
  approved: '已单独核准',
}

/** 回执统一结构：quoteHtml 保留引文与重点标记（渲染时再过内容白名单），note 只是普通字句。 */
export interface Receipt {
  id: string
  no: string
  title: string
  at: string
  operator?: string
  /** 引文 HTML：允许段落、重点与引述标记。 */
  quoteHtml?: string
  /** 普通附注：纯文本，任何标记都只留下字句。 */
  note?: string
  refs?: string[]
}

export interface IntakeReceipt extends Receipt {
  kind: 'intake'
  roundNo: number
  segment: SegmentId
  evidenceKind: EvidenceKind
  sourceId: number
  /** 来件/补件编号，同一轮同一来件只记一次。 */
  carrier: string
  itemTitle: string
  audience: 'review' | 'public'
  dedupeKey: string
}

export interface IntakeBatch {
  carrier: string
  at: string
  receiptIds: string[]
}

export interface SignOff extends Receipt {
  kind: 'signoff'
  roundNo: number
  sheetNo: string
  /** 签收单覆盖的区段；首轮那张是东西两段共用。 */
  segments: SegmentId[]
  signer: string
  /** 已被更正撤回签收的区段（只撤东段，不牵连西段）。 */
  withdrawnSegments: SegmentId[]
  correctionIds: string[]
  dedupeKey: string
}

export interface Approval extends Receipt {
  kind: 'approval'
  roundNo: number
  /** east / west 为区段核准，all 为全件核准。 */
  scope: SegmentId | 'all'
  segments: SegmentId[]
  approver: string
  basis: { signOffIds: string[]; intakeIds: string[] }
}

export interface WithdrawalReceipt extends Receipt {
  kind: 'withdrawal'
  roundNo: number
  reason?: string
}

export interface Round {
  no: number
  state: RoundState
  openedAt: string
  closedAt?: string
  /** 首轮为「送交审读」回执；重送轮为「重送」回执。 */
  submission: Receipt
  withdrawal?: WithdrawalReceipt
  /** 重送轮注明来自哪一轮。 */
  resendOf?: number
  intakes: IntakeReceipt[]
  intakeBatches: IntakeBatch[]
  signOffs: SignOff[]
  approvals: Approval[]
}

export type TodoType = 'resign' | 'edition_correction' | 'missing_material' | 'info'

export interface FlowTodo {
  id: string
  report: string
  /** 待办归属于哪一轮（补签回到本轮）。 */
  roundNo: number
  type: TodoType
  title: string
  detail: string
  segment?: SegmentId
  status: 'open' | 'done'
  /** 接班人重进后跳转的去向路由。 */
  destination: string
  linkLabel: string
  refKind?: 'signoff' | 'receipt' | 'edition' | 'correction'
  refId?: string
  createdAt: string
  resolvedAt?: string
  dedupeKey?: string
}

export type CorrectionBranch = 'edition_chase' | 'resign_todo'

export interface Correction {
  id: string
  no: string
  report: string
  /** 被更正的签收单所在轮次（首轮 = 1）。 */
  sourceRoundNo: number
  signOffId: string
  segment: SegmentId
  carrier: string
  title: string
  note: string
  at: string
  branch: CorrectionBranch
  /** 分支一：实际出具的区段副本版次。 */
  editionNumber?: number
  /** 分支二：回到本轮的补签待办 id。 */
  todoId?: string
  status: 'pending' | 'resolved'
  dedupeKey: string
}

export interface IssueAttempt {
  id: string
  report: string
  roundNo: number
  segment: SegmentId | 'all'
  at: string
  ok: boolean
  message: string
  editionNumber?: number
}

export interface ReportFlow {
  report: string
  rounds: Round[]
  corrections: Correction[]
  todos: FlowTodo[]
  attempts: IssueAttempt[]
  /** 全报告流转回执序列号，保证回执编号唯一。 */
  seq: number
  updatedAt: string
}

export interface EngineResult<T = undefined> {
  ok: boolean
  message: string
  flow: ReportFlow
  duplicated?: boolean
  data?: T
}

export interface ClockInput {
  now?: string
  operator?: string
}

export interface SubmitInput extends ClockInput {
  quoteHtml?: string
  note?: string
  /** 送审时引用的关键指标引文，缺省给报告级默认引文。 */
  quoteTitle?: string
}

export interface WithdrawInput extends ClockInput {
  roundNo?: number
  reason?: string
  note?: string
}

export interface IntakeInput extends ClockInput {
  roundNo?: number
  segment: SegmentId
  evidenceKind: EvidenceKind
  sourceId: number
  itemTitle: string
  carrier: string
  quoteHtml: string
  audience?: 'review' | 'public'
  note?: string
}

export interface SignOffInput extends ClockInput {
  roundNo?: number
  sheetNo?: string
  title?: string
  segments?: SegmentId[]
  signer?: string
  quoteHtml?: string
  note?: string
  /** 由更正补签触发时关联的更正 id。 */
  correctionId?: string
}

export interface ApproveInput extends ClockInput {
  segment?: SegmentId
  approver?: string
  quoteHtml?: string
  note?: string
}

export interface CorrectionInput extends ClockInput {
  carrier: string
  segment?: SegmentId
  signOffId?: string
  title?: string
  note?: string
}

export interface EditionRef {
  number: number
  segment?: string
}

const DEFAULT_EAST_QUOTE =
  '<p>报告按东西两段组织审读，本轮材料按轮次受理；<strong>东段措施补件已核实恢复</strong>，西段仍须补齐。</p>'

/** 普通附注只留下字句：先去掉脚本/样式块，再剥掉所有标记并合并空白。 */
export function plainTextMarkup(value: string | undefined | null): string {
  if (!value) return ''
  return value
    .replace(/<\s*(script|style|template|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*(br|p|div|li|blockquote|strong|em|b|i|u|ul|ol|span|section)[^>]*>/gi, ' ')
    .replace(/<\/\s*(br|p|div|li|blockquote|strong|em|b|i|u|ul|ol|span|section)\s*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

export function emptyFlow(report: string, now = new Date().toISOString()): ReportFlow {
  return { report, rounds: [], corrections: [], todos: [], attempts: [], seq: 0, updatedAt: now }
}

function clone(flow: ReportFlow): ReportFlow {
  return structuredClone(flow)
}

function stamp(flow: ReportFlow, now: string): ReportFlow {
  flow.updatedAt = now
  return flow
}

function takeReceipt(flow: ReportFlow, prefix: string, title: string, at: string, extra: Partial<Receipt> = {}): Receipt {
  flow.seq += 1
  return {
    id: `${prefix}-${flow.seq}`,
    no: `RCPT-${String(flow.seq).padStart(4, '0')}`,
    title,
    at,
    ...extra,
  }
}

export function latestRound(flow: ReportFlow): Round | undefined {
  return flow.rounds[flow.rounds.length - 1]
}

/** 当前可操作轮次：必须仍在审读中（撤回/核准封存的轮次不能再受理）。 */
export function activeRound(flow: ReportFlow): Round | undefined {
  for (let i = flow.rounds.length - 1; i >= 0; i -= 1) {
    if (flow.rounds[i].state === 'in_review') return flow.rounds[i]
  }
  return undefined
}

export function findRound(flow: ReportFlow, no: number | undefined): Round | undefined {
  if (no === undefined) return activeRound(flow)
  return flow.rounds.find((round) => round.no === no)
}

export function deriveReportStatus(flow: ReportFlow): string | null {
  const round = latestRound(flow)
  if (!round) return null
  if (round.state === 'withdrawn') return '已撤回'
  if (round.state === 'approved') return '已核准'
  return '待审读'
}

export interface SegmentReadiness {
  segment: SegmentId
  state: SegmentState
  roundNo: number | null
  intakeIds: string[]
  signOffs: SignOff[]
  signOffIds: string[]
  approval?: Approval
  canApprove: boolean
  blockers: string[]
}

/**
 * 区段齐证判断：
 *  - 本轮（当前审读轮）必须有该区段的实收回执——历史轮次回执不能代替本轮实收；
 *  - 必须存在覆盖该区段且未被更正撤回的指标签收单（首轮共用单可作为东段核准依据，
 *    但只有共用单、没有本轮西段实收时，绝不能把西段一起核准）；
 *  - 该区段在本轮已有核准记录则视为已核准（重复核准幂等返回原记录）。
 */
export function segmentReadiness(flow: ReportFlow, round: Round | undefined, segment: SegmentId): SegmentReadiness {
  const blockers: string[] = []
  if (!round) {
    return {
      segment, state: 'none', roundNo: null, intakeIds: [], signOffs: [], signOffIds: [],
      canApprove: false, blockers: ['没有进行中的审读轮次，请先送交审读或重送。'],
    }
  }
  const approvals = round.approvals.filter(
    (approval) => approval.scope === segment || approval.scope === 'all',
  )
  const approval = approvals[approvals.length - 1]
  const intakes = round.intakes.filter((item) => item.segment === segment)
  const signOffs = flow.rounds
    .flatMap((item) => item.signOffs)
    .filter((sheet) => sheet.segments.includes(segment) && !sheet.withdrawnSegments.includes(segment))
    .sort((a, b) => b.roundNo - a.roundNo || (a.at < b.at ? 1 : -1))

  if (approval) {
    return {
      segment, state: 'approved', roundNo: round.no,
      intakeIds: intakes.map((item) => item.id),
      signOffs, signOffIds: signOffs.map((sheet) => sheet.id),
      approval, canApprove: true, blockers,
    }
  }

  if (intakes.length === 0) {
    blockers.push(`第 ${round.no} 轮尚无${SEGMENT_LABELS[segment]}措施/材料的本轮实收回执，历史回执不能代替本轮实收。`)
  }
  if (signOffs.length === 0) {
    blockers.push(`缺少覆盖${SEGMENT_LABELS[segment]}且未被更正撤回的指标签收单。`)
  }
  return {
    segment,
    state: intakes.length > 0 ? 'received' : 'none',
    roundNo: round.no,
    intakeIds: intakes.map((item) => item.id),
    signOffs,
    signOffIds: signOffs.map((sheet) => sheet.id),
    canApprove: blockers.length === 0,
    blockers,
  }
}

export interface IssueGate {
  allowed: boolean
  round?: Round
  approval?: Approval
  blockers: string[]
}

/** 证据包签发入口的唯一闸门：只认本轮的区段核准（或全件核准）。 */
export function issueGate(flow: ReportFlow, segment: SegmentId | 'all'): IssueGate {
  const round = activeRound(flow)
  if (!round) {
    const last = latestRound(flow)
    if (last && last.state === 'approved' && segment === 'all') {
      const approval = last.approvals.at(-1)
      return { allowed: true, round: last, approval, blockers: [] }
    }
    return { allowed: false, blockers: ['当前没有审读中的轮次，且没有可依据的已核准轮次。'] }
  }
  if (segment === 'all') {
    const allApproval = round.approvals.find((item) => item.scope === 'all')
    if (allApproval) return { allowed: true, round, approval: allApproval, blockers: [] }
    const east = segmentReadiness(flow, round, 'east')
    const west = segmentReadiness(flow, round, 'west')
    const approvedBoth = east.state === 'approved' && west.state === 'approved'
    if (approvedBoth) {
      return { allowed: true, round, blockers: [] }
    }
    return {
      allowed: false,
      blockers: ['全件副本须等东西两段均在本轮核准；可先签发已单独核准的区段副本。', ...east.blockers, ...west.blockers],
    }
  }
  const readiness = segmentReadiness(flow, round, segment)
  if (readiness.state === 'approved' && readiness.approval) {
    return { allowed: true, round, approval: readiness.approval, blockers: [] }
  }
  if (readiness.state === 'received') {
    return {
      allowed: false,
      round,
      blockers: [`${SEGMENT_LABELS[segment]}材料仅有本轮实收回执，尚未从本轮核准，不能签出${SEGMENT_LABELS[segment]}副本。`],
    }
  }
  return { allowed: false, round, blockers: readiness.blockers }
}

/** 经办人从报告编辑送交审读；撤回后再次调用即重送（开新一轮）。 */
export function submitRound(flow: ReportFlow | null, report: string, input: SubmitInput = {}): EngineResult<{ roundNo: number; resendOf?: number }> {
  const now = input.now ?? new Date().toISOString()
  const base = flow ?? emptyFlow(report, now)
  const next = clone(base)
  const last = latestRound(next)
  if (last && last.state === 'in_review') {
    return {
      ok: true, duplicated: true, flow: base,
      message: `第 ${last.no} 轮已在审读中，重复送交只记一次，仍为第 ${last.no} 轮。`,
      data: { roundNo: last.no },
    }
  }
  const roundNo = next.rounds.length + 1
  const isResend = Boolean(last && last.state === 'withdrawn')
  const quoteHtml = input.quoteHtml && input.quoteHtml.trim()
    ? input.quoteHtml
    : (isResend
      ? `<p>报告 ${report} 第 ${roundNo} 轮<strong>重送审读</strong>；上一轮已撤回，本轮按轮次重新受理东西两段材料，西段补做后再核全件。</p>`
      : DEFAULT_EAST_QUOTE.replace('报告按东西两段组织审读，', `报告 ${report} 按东西两段组织审读，`))
  const submission = takeReceipt(next, 'SEND', isResend ? `第 ${roundNo} 轮重送回执` : `第 ${roundNo} 轮送审回执`, now, {
    operator: input.operator ?? '经办人',
    quoteHtml,
    note: plainTextMarkup(input.note),
  })
  const round: Round = {
    no: roundNo,
    state: 'in_review',
    openedAt: now,
    submission,
    resendOf: isResend ? last?.no : undefined,
    intakes: [],
    intakeBatches: [],
    signOffs: [],
    approvals: [],
  }
  next.rounds.push(round)
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: isResend
      ? `已重送：开启第 ${roundNo} 轮，首轮历史回执保留可查，本轮材料须重新实收。`
      : `已送交审读，开启第 ${roundNo} 轮；送审回执已留存引文与重点。`,
    data: { roundNo, resendOf: round.resendOf },
  }
}

/** 撤回当前轮次；首轮撤回后其签收单与回执全部封存可查。 */
export function withdrawRound(flow: ReportFlow, input: WithdrawInput = {}): EngineResult<{ roundNo: number }> {
  const now = input.now ?? new Date().toISOString()
  const next = clone(flow)
  const round = findRound(next, input.roundNo)
  if (!round) return { ok: false, flow, message: '没有可撤回的审读轮次。' }
  if (round.state !== 'in_review') {
    return { ok: false, flow, message: `第 ${round.no} 轮当前为「${ROUND_STATE_LABELS[round.state]}」，不能撤回。` }
  }
  const reason = plainTextMarkup(input.reason ?? input.note ?? '经办人申请撤回本轮审读，待补材料后重送。')
  const receipt = takeReceipt(next, 'WDR', `第 ${round.no} 轮撤回回执`, now, {
    operator: input.operator ?? '经办人',
    quoteHtml: `<p>第 ${round.no} 轮审读<strong>已撤回</strong>；本轮已签收、实收的历史回执原样保留。</p>`,
    note: reason,
  }) as WithdrawalReceipt
  receipt.kind = 'withdrawal'
  receipt.roundNo = round.no
  receipt.reason = reason
  round.withdrawal = receipt
  round.state = 'withdrawn'
  round.closedAt = now
  stamp(next, now)
  return { ok: true, flow: next, message: `第 ${round.no} 轮已撤回，历史回执仍可查；可在报告编辑发起重送。`, data: { roundNo: round.no } }
}

/** 登记一条本轮实收回执（同一来件编号本轮只记一次）。 */
export function registerIntake(flow: ReportFlow, input: IntakeInput): EngineResult<{ receipt: IntakeReceipt; duplicated: boolean }> {
  const now = input.now ?? new Date().toISOString()
  const next = clone(flow)
  const round = findRound(next, input.roundNo)
  if (!round) return { ok: false, flow, message: '没有进行中的审读轮次：请先送交审读或重送，旧页面/旧轮次操作不能代替本轮实收。' }
  if (round.state !== 'in_review') return { ok: false, flow, message: `第 ${round.no} 轮已封存，不能再登记本轮实收。` }
  const carrier = input.carrier.trim()
  if (!carrier) return { ok: false, flow, message: '请填写来件/补件编号。' }
  const quoteHtml = input.quoteHtml?.trim()
  if (!quoteHtml || !plainTextMarkup(quoteHtml)) return { ok: false, flow, message: '补件引文需要可见正文（支持段落与重点标记）。' }

  const dedupeKey = `${round.no}|${input.segment}|${input.evidenceKind}|${input.sourceId}|${carrier}`
  const existingItem = round.intakes.find((item) => item.dedupeKey === dedupeKey)
  const existingBatch = round.intakeBatches.find((batch) => batch.carrier === carrier)
  if (existingItem || existingBatch) {
    const first = existingItem ?? round.intakes.find((item) => item.id === existingBatch?.receiptIds[0])
    return {
      ok: true, duplicated: true, flow,
      message: `来件 ${carrier} 在第 ${round.no} 轮已实收并出具回执${first ? `（${first.no}）` : ''}，重复提交本轮只记一次。`,
      data: { receipt: first as IntakeReceipt, duplicated: true },
    }
  }

  const receipt = takeReceipt(next, 'RCV', `${SEGMENT_LABELS[input.segment]}材料实收回执`, now, {
    operator: input.operator ?? '审读员',
    quoteHtml,
    note: plainTextMarkup(input.note),
    refs: [carrier],
  }) as IntakeReceipt
  receipt.kind = 'intake'
  receipt.roundNo = round.no
  receipt.segment = input.segment
  receipt.evidenceKind = input.evidenceKind
  receipt.sourceId = input.sourceId
  receipt.carrier = carrier
  receipt.itemTitle = input.itemTitle
  receipt.audience = input.audience ?? 'review'
  receipt.dedupeKey = dedupeKey
  round.intakes.push(receipt)
  round.intakeBatches.push({ carrier, at: now, receiptIds: [receipt.id] })
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: `第 ${round.no} 轮${SEGMENT_LABELS[input.segment]}补件已实收，回执 ${receipt.no}；${SEGMENT_LABELS[input.segment]}材料状态更新为「已实收·待核准」。`,
    data: { receipt, duplicated: false },
  }
}

export interface IntakeBatchItemInput {
  segment: SegmentId
  evidenceKind: EvidenceKind
  sourceId: number
  itemTitle: string
  quoteHtml: string
  audience?: 'review' | 'public'
  note?: string
}

export interface IntakeBatchInput extends ClockInput {
  roundNo?: number
  carrier: string
  items: IntakeBatchItemInput[]
}

/**
 * 一次来件登记可含多条证据（同一 carrier）。整个批次在同一轮只记一次：
 * 重复登记同一 carrier 直接返回已有回执，不追加条目。
 */
export function registerIntakeBatch(
  flow: ReportFlow,
  input: IntakeBatchInput,
): EngineResult<{ receipts: IntakeReceipt[]; duplicated: boolean }> {
  const now = input.now ?? new Date().toISOString()
  const next = clone(flow)
  const round = findRound(next, input.roundNo)
  if (!round) return { ok: false, flow, message: '没有进行中的审读轮次：请先送交审读或重送，旧轮次操作不能代替本轮实收。' }
  if (round.state !== 'in_review') return { ok: false, flow, message: `第 ${round.no} 轮已封存，不能再登记本轮实收。` }
  const carrier = input.carrier.trim()
  if (!carrier) return { ok: false, flow, message: '请填写来件/补件编号。' }
  if (!input.items.length || input.items.length > 100) return { ok: false, flow, message: '来件条目数需在 1 至 100 条之间。' }

  const existingBatch = round.intakeBatches.find(batch => batch.carrier === carrier)
  if (existingBatch) {
    const receipts = existingBatch.receiptIds
      .map(id => round.intakes.find(item => item.id === id))
      .filter((item): item is IntakeReceipt => Boolean(item))
    return {
      ok: true, duplicated: true, flow,
      message: `来件 ${carrier} 在第 ${round.no} 轮已整批实收（${receipts.length} 条回执），重复登记本轮只记一次。`,
      data: { receipts, duplicated: true },
    }
  }

  for (const item of input.items) {
    if (!item.quoteHtml?.trim() || !plainTextMarkup(item.quoteHtml)) {
      return { ok: false, flow, message: `来件 ${carrier} 含空白证据（${SEGMENT_LABELS[item.segment]}）。` }
    }
  }

  const receipts: IntakeReceipt[] = []
  input.items.forEach((item, index) => {
    const dedupeKey = `${round.no}|batch|${carrier}|${index}|${item.segment}|${item.evidenceKind}|${item.sourceId}`
    const receipt = takeReceipt(next, 'RCV', `${SEGMENT_LABELS[item.segment]}材料实收回执`, now, {
      operator: input.operator ?? '审读员',
      quoteHtml: item.quoteHtml,
      note: plainTextMarkup(item.note),
      refs: [carrier],
    }) as IntakeReceipt
    receipt.kind = 'intake'
    receipt.roundNo = round.no
    receipt.segment = item.segment
    receipt.evidenceKind = item.evidenceKind
    receipt.sourceId = item.sourceId
    receipt.carrier = carrier
    receipt.itemTitle = item.itemTitle
    receipt.audience = item.audience ?? 'review'
    receipt.dedupeKey = dedupeKey
    round.intakes.push(receipt)
    receipts.push(receipt)
  })
  round.intakeBatches.push({ carrier, at: now, receiptIds: receipts.map(receipt => receipt.id) })
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: `来件 ${carrier} 的 ${receipts.length} 条材料已按第 ${round.no} 轮区段实收并出具回执。`,
    data: { receipts, duplicated: false },
  }
}

/** 审读员签收指标签收单；默认开一张覆盖东西两段的共用单（首轮场景）。 */
export function signIndicatorSheet(flow: ReportFlow, input: SignOffInput = {}): EngineResult<{ signOff: SignOff; duplicated: boolean }> {
  const now = input.now ?? new Date().toISOString()
  const next = clone(flow)
  const round = findRound(next, input.roundNo)
  if (!round) return { ok: false, flow, message: '没有进行中的审读轮次，无法签收指标单。' }
  if (round.state !== 'in_review') return { ok: false, flow, message: `第 ${round.no} 轮已封存，不能补签本轮指标单。` }
  const segments = input.segments && input.segments.length ? Array.from(new Set(input.segments)) as SegmentId[] : [...ALL_SEGMENTS]
  const sheetNo = (input.sheetNo ?? `SIGN-${flow.report}-R${round.no}`).trim()
  const dedupeKey = `${round.no}|signoff|${[...segments].sort().join('+')}|${sheetNo}`
  const existing = round.signOffs.find((sheet) => sheet.dedupeKey === dedupeKey)
  if (existing) {
    return {
      ok: true, duplicated: true, flow,
      message: `签收单 ${sheetNo} 已在第 ${round.no} 轮签收（${existing.no}），重复签收只记一次。`,
      data: { signOff: existing, duplicated: true },
    }
  }
  const quoteHtml = input.quoteHtml?.trim() || `<p>指标签收：<strong>临时供电备用率 76%</strong>，本单覆盖${segments.map((s) => SEGMENT_LABELS[s]).join('、')}。</p>`
  const receipt = takeReceipt(next, 'SIGN', input.title ?? `指标签收单 ${sheetNo}`, now, {
    operator: input.signer ?? '首轮审读员',
    quoteHtml,
    note: plainTextMarkup(input.note),
  }) as SignOff
  receipt.kind = 'signoff'
  receipt.roundNo = round.no
  receipt.sheetNo = sheetNo
  receipt.segments = segments
  receipt.signer = input.signer ?? '首轮审读员'
  receipt.withdrawnSegments = []
  receipt.correctionIds = input.correctionId ? [input.correctionId] : []
  receipt.dedupeKey = dedupeKey
  round.signOffs.push(receipt)
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: `指标签收单 ${sheetNo} 已签收，覆盖${segments.map((s) => SEGMENT_LABELS[s]).join('、')}；签收引文与重点已留存。`,
    data: { signOff: receipt, duplicated: false },
  }
}

function approvalQuote(flow: ReportFlow, round: Round, scope: SegmentId | 'all', readiness: SegmentReadiness[]): string {
  if (scope === 'all') {
    return `<p>第 ${round.no} 轮核准报告全件：东段、西段均凭<strong>本轮实收回执</strong>与有效指标签收单齐证，<strong>准予核准</strong>。</p>`
  }
  const one = readiness.find((item) => item.segment === scope)
  const intakeCount = one?.intakeIds.length ?? 0
  const sheets = one?.signOffs.map((sheet) => sheet.sheetNo).join('、') ?? ''
  return `<p>第 ${round.no} 轮核准${SEGMENT_LABELS[scope]}：本轮实收 ${intakeCount} 份补件，依据签收单 ${sheets || '（无）'}；<strong>${SEGMENT_LABELS[scope]}齐证，准予单独核准</strong>。整份报告其余区段仍待审。</p>`
}

/** 从本轮点核准：默认核准单个区段；scope='all' 核准全件。 */
export function approveFromRound(
  flow: ReportFlow,
  input: ApproveInput & { scope?: SegmentId | 'all' } = {},
): EngineResult<{ approval: Approval }> {
  const now = input.now ?? new Date().toISOString()
  const scope = input.scope ?? input.segment ?? 'all'
  const next = clone(flow)
  const round = activeRound(next)
  if (!round) return { ok: false, flow, message: '当前没有审读中的轮次，不能从本轮点核准报告。' }

  if (scope === 'all') {
    const existing = round.approvals.find((item) => item.scope === 'all')
    if (existing) {
      return { ok: true, duplicated: true, flow, message: `第 ${round.no} 轮全件已核准（${existing.no}），重复核准只记一次。`, data: { approval: existing } }
    }
    const east = segmentReadiness(next, round, 'east')
    const west = segmentReadiness(next, round, 'west')
    const blocked = [...east.blockers, ...west.blockers].filter((msg, idx, arr) => arr.indexOf(msg) === idx)
    if (blocked.length) {
      return { ok: false, flow, message: `不能核准全件：${blocked.join(' ')}` }
    }
    const receipt = takeReceipt(next, 'APPR', `第 ${round.no} 轮全件核准回执`, now, {
      operator: input.approver ?? '值班核准人',
      quoteHtml: input.quoteHtml?.trim() || approvalQuote(next, round, 'all', [east, west]),
      note: plainTextMarkup(input.note),
      refs: [...east.signOffIds, ...west.signOffIds, ...east.intakeIds, ...west.intakeIds],
    }) as Approval
    receipt.kind = 'approval'
    receipt.roundNo = round.no
    receipt.scope = 'all'
    receipt.segments = ALL_SEGMENTS
    receipt.approver = input.approver ?? '值班核准人'
    receipt.basis = { signOffIds: [...east.signOffIds, ...west.signOffIds], intakeIds: [...east.intakeIds, ...west.intakeIds] }
    round.approvals.push(receipt)
    round.state = 'approved'
    round.closedAt = now
    stamp(next, now)
    return { ok: true, flow: next, message: `第 ${round.no} 轮报告全件已核准，报告状态流转为「已核准」。`, data: { approval: receipt } }
  }

  const readiness = segmentReadiness(next, round, scope)
  if (readiness.state === 'approved' && readiness.approval) {
    return { ok: true, duplicated: true, flow, message: `${SEGMENT_LABELS[scope]}已在第 ${round.no} 轮核准（${readiness.approval.no}），重复核准只记一次。`, data: { approval: readiness.approval } }
  }
  if (!readiness.canApprove) {
    return { ok: false, flow, message: `不能核准${SEGMENT_LABELS[scope]}：${readiness.blockers.join(' ')}` }
  }
  const receipt = takeReceipt(next, 'APPR', `第 ${round.no} 轮${SEGMENT_LABELS[scope]}核准回执`, now, {
    operator: input.approver ?? '值班核准人',
    quoteHtml: input.quoteHtml?.trim() || approvalQuote(next, round, scope, [readiness]),
    note: plainTextMarkup(input.note),
    refs: [...readiness.signOffIds, ...readiness.intakeIds],
  }) as Approval
  receipt.kind = 'approval'
  receipt.roundNo = round.no
  receipt.scope = scope
  receipt.segments = [scope]
  receipt.approver = input.approver ?? '值班核准人'
  receipt.basis = { signOffIds: readiness.signOffIds, intakeIds: readiness.intakeIds }
  round.approvals.push(receipt)
  // 单独核准一个区段时轮次仍在审读：整份报告仍待审，另一区段继续补做。
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: `第 ${round.no} 轮${SEGMENT_LABELS[scope]}已正式核准并留下核准依据；整份报告仍待审，可据此签发${SEGMENT_LABELS[scope]}副本。`,
    data: { approval: receipt },
  }
}

export function recordIssueAttempt(flow: ReportFlow, attempt: Omit<IssueAttempt, 'id' | 'at'> & { at?: string }): ReportFlow {
  const now = attempt.at ?? new Date().toISOString()
  const next = clone(flow)
  next.seq += 1
  next.attempts.push({ id: `ATT-${next.seq}`, at: now, ...attempt })
  stamp(next, now)
  return next
}

export interface CorrectionResultData {
  correction: Correction
  todo?: FlowTodo
  editionNumber?: number
}

/**
 * 登记「首轮审读员撤回东段指标签收」的更正。
 * editionRefs 来自证据包实际出具的副本：有东段已签发副本 → 追办分支；否则 → 本轮补签待办。
 */
export function registerCorrection(
  flow: ReportFlow,
  input: CorrectionInput,
  editionRefs: EditionRef[] = [],
): EngineResult<CorrectionResultData> {
  const now = input.now ?? new Date().toISOString()
  const segment: SegmentId = input.segment ?? 'east'
  const carrier = input.carrier.trim()
  if (!carrier) return { ok: false, flow, message: '请填写更正编号/来件编号。' }
  const next = clone(flow)

  // 同一更正编号重复提交只记一次（即使原签收的该段标记已被撤回，也能命中旧更正）。
  const priorCorrection = next.corrections.find(item => item.carrier === carrier && item.segment === segment)
  if (priorCorrection) {
    const priorTodo = next.todos.find(item => item.id === priorCorrection.todoId)
    return {
      ok: true, duplicated: true, flow,
      message: `更正 ${carrier} 已登记（${priorCorrection.no}，去向：${priorCorrection.branch === 'edition_chase' ? `第 ${priorCorrection.editionNumber} 版副本追办` : '本轮补签待办'}），重复提交只记一次。`,
      data: { correction: priorCorrection, todo: priorTodo, editionNumber: priorCorrection.editionNumber },
    }
  }

  let signOff: SignOff | undefined
  if (input.signOffId) signOff = next.rounds.flatMap((r) => r.signOffs).find((sheet) => sheet.id === input.signOffId)
  if (!signOff) {
    signOff = next.rounds
      .flatMap((round) => round.signOffs.map((sheet) => ({ round, sheet })))
      .filter((entry) => entry.sheet.segments.includes(segment) && !entry.sheet.withdrawnSegments.includes(segment))
      .sort((a, b) => a.round.no - b.round.no)[0]?.sheet
  }
  if (!signOff) return { ok: false, flow, message: `找不到覆盖${SEGMENT_LABELS[segment]}且仍有效的首轮指标签收单，无法登记撤回更正。` }

  const dedupeKey = `${signOff.id}|${segment}|${carrier}`

  const issued = editionRefs
    .filter((edition) => edition.segment === segment || edition.segment === 'all')
    .sort((a, b) => b.number - a.number)[0]

  next.seq += 1
  const correction: Correction = {
    id: `CORR-${next.seq}`,
    no: `CORR-R${signOff.roundNo}-${carrier}`,
    report: next.report,
    sourceRoundNo: signOff.roundNo,
    signOffId: signOff.id,
    segment,
    carrier,
    title: input.title?.trim() || `首轮审读员撤回${SEGMENT_LABELS[segment]}指标签收的更正`,
    note: plainTextMarkup(input.note || `更正：撤回第 ${signOff.roundNo} 轮签收单 ${signOff.sheetNo} 中${SEGMENT_LABELS[segment]}指标签收。`),
    at: now,
    branch: issued ? 'edition_chase' : 'resign_todo',
    status: 'pending',
    dedupeKey,
  }
  signOff.withdrawnSegments = Array.from(new Set([...signOff.withdrawnSegments, segment]))
  signOff.correctionIds.push(correction.id)
  next.corrections.push(correction)

  const current = activeRound(next) ?? latestRound(next)
  if (issued) {
    correction.editionNumber = issued.number
    next.seq += 1
    const todo: FlowTodo = {
      id: `TODO-${next.seq}`,
      report: next.report,
      roundNo: current?.no ?? signOff.roundNo,
      type: 'edition_correction',
      title: `第 ${issued.number} 版${SEGMENT_LABELS[segment]}副本：东段签收更正追办`,
      detail: `更正 ${carrier} 撤回了首轮签收单 ${signOff.sheetNo} 的${SEGMENT_LABELS[segment]}指标签收；第 ${issued.number} 版${SEGMENT_LABELS[segment]}副本已实际出具，须从该副本追办${SEGMENT_LABELS[segment]}更正，原副本按签发时内容照原样留存可查。`,
      segment,
      status: 'open',
      destination: '/dossier',
      linkLabel: `打开证据包第 ${issued.number} 版副本`,
      refKind: 'edition',
      refId: String(issued.number),
      createdAt: now,
      dedupeKey: `edition-correction|${issued.number}|${correction.id}`,
    }
    next.todos.push(todo)
    correction.todoId = todo.id
    stamp(next, now)
    return {
      ok: true, flow: next,
      message: `更正已按「已签发副本」分支处理：从实际出具的第 ${issued.number} 版${SEGMENT_LABELS[segment]}副本追办更正，原副本保持原样可查；报告编辑待办已回写追办去向。`,
      data: { correction, todo, editionNumber: issued.number },
    }
  }

  next.seq += 1
  const segmentReceipts = current?.intakes.filter((item) => item.segment === segment) ?? []
  const receiptText = segmentReceipts.length
    ? segmentReceipts.map((item) => `${item.no}（来件 ${item.carrier}）`).join('、')
    : '暂无'
  const todo: FlowTodo = {
    id: `TODO-${next.seq}`,
    report: next.report,
    roundNo: current?.no ?? signOff.roundNo,
    type: 'resign',
    title: `第 ${current?.no ?? signOff.roundNo} 轮补签${SEGMENT_LABELS[segment]}指标（更正 ${carrier}）`,
    detail: `首轮签收单 ${signOff.sheetNo} 的${SEGMENT_LABELS[segment]}指标签收已被更正撤回；本轮${SEGMENT_LABELS[segment]}措施实收回执 ${receiptText} 仍可续查，请在本轮补签${SEGMENT_LABELS[segment]}指标；没有已签发副本，无须追办未签发副本。`,
    segment,
    status: 'open',
    destination: '/report-flow',
    linkLabel: '回到本轮补签',
    refKind: 'signoff',
    refId: signOff.id,
    createdAt: now,
    dedupeKey: `resign|${current?.no ?? signOff.roundNo}|${segment}|${correction.id}`,
  }
  next.todos.push(todo)
  correction.todoId = todo.id
  stamp(next, now)
  return {
    ok: true, flow: next,
    message: `更正已按「仅实收未签发」分支处理：回到第 ${current?.no ?? signOff.roundNo} 轮补签待办，${SEGMENT_LABELS[segment]}措施实收回执保留可续查，不产生副本追办。`,
    data: { correction, todo },
  }
}

/** 从补签待办发起本轮补签，完成后关闭待办与对应更正。 */
export function resignFromTodo(
  flow: ReportFlow,
  todoId: string,
  input: SignOffInput = {},
): EngineResult<{ signOff: SignOff }> {
  const now = input.now ?? new Date().toISOString()
  const todo = flow.todos.find((item) => item.id === todoId)
  if (!todo) return { ok: false, flow, message: '没有找到这条补签待办。' }
  if (todo.type !== 'resign') return { ok: false, flow, message: '该待办不是本轮补签待办。' }
  const correction = flow.corrections.find((item) => item.todoId === todoId)
  const signResult = signIndicatorSheet(flow, {
    ...input,
    roundNo: todo.roundNo,
    segments: todo.segment ? [todo.segment] : ALL_SEGMENTS,
    sheetNo: input.sheetNo ?? `SIGN-${flow.report}-R${todo.roundNo}-RESIGN-${correction?.carrier ?? todo.id}`,
    title: input.title ?? `第 ${todo.roundNo} 轮${todo.segment ? SEGMENT_LABELS[todo.segment] : ''}指标补签单`,
    correctionId: correction?.id,
    signer: input.signer ?? '审读员',
  })
  if (!signResult.ok || !signResult.flow) return { ok: false, flow, message: signResult.message }
  const next = signResult.flow
  const nextTodo = next.todos.find((item) => item.id === todoId)
  if (nextTodo) {
    nextTodo.status = 'done'
    nextTodo.resolvedAt = now
  }
  if (correction) {
    const nextCorrection = next.corrections.find((item) => item.id === correction.id)
    if (nextCorrection) nextCorrection.status = 'resolved'
  }
  stamp(next, now)
  return { ok: true, flow: next, message: `已在第 ${todo.roundNo} 轮完成${todo.segment ? SEGMENT_LABELS[todo.segment] : ''}指标补签，补签待办已关闭，更正去向可查。`, data: { signOff: signResult.data!.signOff } }
}

export function completeTodo(flow: ReportFlow, todoId: string): EngineResult<{ todo: FlowTodo }> {
  const now = new Date().toISOString()
  const next = clone(flow)
  const todo = next.todos.find((item) => item.id === todoId)
  if (!todo) return { ok: false, flow, message: '没有找到这条待办。' }
  todo.status = 'done'
  todo.resolvedAt = now
  if (todo.type === 'edition_correction') {
    const correction = next.corrections.find((item) => item.todoId === todoId)
    if (correction) correction.status = 'resolved'
  }
  stamp(next, now)
  return { ok: true, flow: next, message: '待办已标记处理完成，记录保留可查。', data: { todo } }
}

export function openTodos(flow: ReportFlow): FlowTodo[] {
  return flow.todos.filter((todo) => todo.status === 'open')
}
