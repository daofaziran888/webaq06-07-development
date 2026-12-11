// @ts-nocheck
/**
 * 动作编排层集成测试：流转引擎 ↔ localStorage 持久化 ↔ 报告编辑条目回写 ↔
 * 证据包区段副本签发与更正挂接。两条更正分支都走真实 actions + dossier 存储。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { resetRows, listRows } from '@/data/local-store'
import { readDossier } from '@/dossier/records'
import { publicEditionDocument } from '@/dossier/edition'
import {
  approveReportAll,
  approveReportSegment,
  issueSegmentCopy,
  receiveRoundIntake,
  receiveSignoffCorrection,
  resignTodo,
  runReportRowAction,
  signReportSheet,
  submitReportReview,
  withdrawReportRound,
  resetReportFlow,
  loadReportFlow,
} from './actions'

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    configurable: true,
  })
  resetRows('report')
  resetReportFlow('REPO-0001')
  resetReportFlow('REPO-0002')
  // 证据包存储也清空
  store.delete('risk-report-desk:dossiers')
})

function driveFirstRoundAndWithdraw(report) {
  expect(submitReportReview(report, {
    operator: '经办人·陈',
    quoteHtml: '<p>送交 <strong>临时供电报告</strong></p>',
    note: '首轮送审附注',
  }).ok).toBe(true)
  const signed = signReportSheet(report, {
    signer: '首轮审读员·林',
    segments: ['east', 'west'],
    sheetNo: `SIGN-${report}-R1-SHARED`,
    quoteHtml: '<p>共用指标单：<strong>备用率 76%</strong></p>',
    note: '东西两段共用',
  })
  expect(signed.ok).toBe(true)
  const withdrawn = withdrawReportRound(report, { reason: '西段待补，撤回。' })
  expect(withdrawn.ok).toBe(true)
  const resent = submitReportReview(report, { note: '重送' })
  expect(resent.ok).toBe(true)
}

function receiveEast(report, carrier = 'SUPP-EAST-R2') {
  return receiveRoundIntake(report, {
    segment: 'east',
    evidenceKind: 'measure',
    sourceId: 901,
    itemTitle: '增加移动供电车',
    carrier,
    audience: 'public',
    quoteHtml: '<p>东段补件：<strong>移动供电车已恢复</strong>，备用率 76%。</p>',
    note: '只证明东段恢复',
  })
}

describe('分支一：东段核准并签发后收到签收更正', () => {
  it('端到端：工作台闸门 → 本轮实收 → 东段核准 → 签发副本 → 更正追办挂到原版且快照不变', () => {
    const report = 'REPO-0001'
    driveFirstRoundAndWithdraw(report)

    // 报告编辑工作台的「核准报告」在西段未齐证时必须被拦截
    const blockedAll = runReportRowAction(report, '核准报告')
    expect(blockedAll.ok).toBe(false)
    expect(blockedAll.message).toContain('不能核准全件')

    const intake = receiveEast(report)
    expect(intake.ok).toBe(true)
    // 重复实收只记一次
    const intakeAgain = receiveEast(report)
    expect(intakeAgain.duplicated).toBe(true)
    expect(loadReportFlow(report).rounds[1].intakes).toHaveLength(1)

    // 仅实收时签发被挡，并留下失败尝试
    const blockedIssue = issueSegmentCopy(report, 'east')
    expect(blockedIssue.ok).toBe(false)
    expect(blockedIssue.message).toContain('实收回执')

    // 从本轮核准东段（报告编辑流转台 / 证据包卡片同一动作）
    const approvedEast = approveReportSegment(report, 'east', { approver: '值班室·周' })
    expect(approvedEast.ok).toBe(true)

    // 报告条目状态仍为待审读（整份报告仍待审），但回写了区段受理摘要
    const row = listRows('report').find(r => r['报告编号'] === report)
    expect(row.status).toBe('待审读')
    expect(String(row['东段受理'])).toContain('东段已核准')
    expect(String(row['西段受理'])).toContain('西段本轮未实收')

    // 核准后签发东段副本成功
    const issued = issueSegmentCopy(report, 'east')
    expect(issued.ok).toBe(true)
    expect(issued.editionNumber).toBe(1)
    const dossierAfterIssue = readDossier(report)
    const edition1 = dossierAfterIssue.editions[0]
    expect(edition1.segment).toBe('east')
    expect(edition1.basis.roundNo).toBe(2)
    expect(edition1.sections.length).toBe(1)
    const snapshotBody = edition1.sections[0].body

    // 副本 HTML 保留引文重点
    const html = publicEditionDocument(report, edition1)
    expect(html).toContain('移动供电车已恢复')
    expect(html).toContain('<strong>移动供电车已恢复</strong>')

    // 下一班登记首轮东段签收更正 → 命中已签发分支
    const correction = receiveSignoffCorrection(report, {
      carrier: 'CORR-EAST-SIGN-01', segment: 'east', note: '撤回东段指标签收',
    })
    expect(correction.ok).toBe(true)
    expect(correction.branch).toBe('edition_chase')
    expect(correction.editionNumber).toBe(1)

    const dossierAfterCorrection = readDossier(report)
    const editionAfter = dossierAfterCorrection.editions[0]
    // 原副本内容照原样不变，只挂更正 id
    expect(editionAfter.sections[0].body).toBe(snapshotBody)
    expect(editionAfter.correctionIds?.length).toBe(1)

    const flow = loadReportFlow(report)
    const chaseTodo = flow.todos.find(t => t.type === 'edition_correction')
    expect(chaseTodo).toBeTruthy()
    expect(chaseTodo.destination).toBe('/dossier')
    expect(chaseTodo.refId).toBe('1')
    // 更正与待办已回写到报告行
    const rowAfter = listRows('report').find(r => r['报告编号'] === report)
    expect(String(rowAfter['流程待办'])).toContain('第 1 版东段副本')
    // 首轮历史签收单仍可查，东段段被标记撤回
    const shared = flow.rounds[0].signOffs[0]
    expect(shared.segments).toEqual(['east', 'west'])
    expect(shared.withdrawnSegments).toEqual(['east'])
  })
})

describe('分支二：东段只实收未签发时收到更正', () => {
  it('更正回到本轮补签待办，不产生副本追办；补签后可续查实收', () => {
    const report = 'REPO-0002'
    driveFirstRoundAndWithdraw(report)
    expect(receiveEast(report, 'SUPP-EAST-R2').ok).toBe(true)

    const failedIssue = issueSegmentCopy(report, 'east')
    expect(failedIssue.ok).toBe(false)
    const dossier = readDossier(report)
    expect(dossier.editions).toHaveLength(0)

    const correction = receiveSignoffCorrection(report, {
      carrier: 'CORR-EAST-SIGN-02', segment: 'east',
    })
    expect(correction.ok).toBe(true)
    expect(correction.branch).toBe('resign_todo')
    expect(correction.editionNumber).toBeUndefined()

    const flow = loadReportFlow(report)
    const resignTodoItem = flow.todos.find(t => t.type === 'resign')
    expect(resignTodoItem).toBeTruthy()
    expect(resignTodoItem.roundNo).toBe(2)
    expect(resignTodoItem.destination).toBe('/report-flow')
    expect(resignTodoItem.detail).toContain('SUPP-EAST-R2')

    // 证据包没有任何副本，也没有更正挂接
    expect(readDossier(report).editions).toHaveLength(0)

    // 接班人在流转台完成本轮补签
    const resigned = resignTodo(report, resignTodoItem.id, {
      signer: '审读员·林', quoteHtml: '<p>补签 <strong>东段指标</strong></p>',
    })
    expect(resigned.ok).toBe(true)
    const after = loadReportFlow(report)
    expect(after.todos.find(t => t.id === resignTodoItem.id).status).toBe('done')
    // 东段实收回执仍在
    expect(after.rounds[1].intakes.filter(i => i.segment === 'east')).toHaveLength(1)

    // 补签 + 实收齐备后，东段核准与签发放行
    expect(approveReportSegment(report, 'east').ok).toBe(true)
    const issued = issueSegmentCopy(report, 'east')
    expect(issued.ok).toBe(true)
    expect(issued.editionNumber).toBe(1)
  })
})

describe('报告工作台动作委托', () => {
  it('送交审读幂等且撤回/重送联动报告行状态', () => {
    const report = 'REPO-0001'
    const first = runReportRowAction(report, '送交审读')
    expect(first.ok).toBe(true)
    expect(listRows('report').find(r => r['报告编号'] === report).status).toBe('待审读')
    const second = runReportRowAction(report, '送交审读')
    expect(second.duplicated).toBe(true)
    const withdraw = runReportRowAction(report, '申请撤回')
    expect(withdraw.ok).toBe(true)
    expect(listRows('report').find(r => r['报告编号'] === report).status).toBe('已撤回')
    const resend = runReportRowAction(report, '送交审读')
    expect(resend.ok).toBe(true)
    expect(loadReportFlow(report).rounds).toHaveLength(2)
    expect(listRows('report').find(r => r['报告编号'] === report).status).toBe('待审读')
  })

  it('未知动作被拒绝', () => {
    expect(runReportRowAction('REPO-0001', '不存在的动作').ok).toBe(false)
  })
})
