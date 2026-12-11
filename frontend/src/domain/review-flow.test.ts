// @ts-nocheck
/**
 * 报告送审 / 撤回 / 重送 + 按轮次按区段受理的关键链路断言。
 * 完整复现题面场景：共用指标签收单 → 首轮撤回 → 东段补件本轮实收 →
 * 东段单独核准/仅实收两条分支 → 东段签收更正的两种去向。
 */
import { describe, it, expect } from 'vitest'
import {
  approveFromRound,
  emptyFlow,
  issueGate,
  plainTextMarkup,
  registerCorrection,
  registerIntake,
  registerIntakeBatch,
  resignFromTodo,
  segmentReadiness,
  signIndicatorSheet,
  submitRound,
  withdrawRound,
  activeRound,
  latestRound,
} from './review-flow'

const T0 = '2026-12-11T08:00:00.000Z'
const t = (minutes: number) => new Date(Date.parse(T0) + minutes * 60000).toISOString()
const REPORT = 'REPO-0001'

function startFirstRound(now = t(0)) {
  const submitted = submitRound(null, REPORT, {
    now,
    operator: '经办人·陈',
    quoteHtml: '<p>送交审读：<strong>临时供电保障报告</strong>，东西两段。</p>',
    note: '请审读员重点核对措施补件',
  })
  expect(submitted.ok).toBe(true)
  return submitted.flow
}

function signSharedSheet(flow, now = t(10), quote) {
  return signIndicatorSheet(flow, {
    now,
    signer: '首轮审读员·林',
    segments: ['east', 'west'],
    sheetNo: 'SIGN-REPO-0001-R1-SHARED',
    quoteHtml: quote ?? '<p>东西两段共用指标签收：<strong>临时供电备用率 76%</strong>。</p>',
    note: '首轮现场签收',
  })
}

function withdrawFirst(flow, now = t(20)) {
  return withdrawRound(flow, { now, reason: '西段材料未齐，申请撤回，待补后重送。' })
}

function resubmitSecond(flow, now = t(40)) {
  return submitRound(flow, REPORT, { now, operator: '经办人·陈', note: '东段补件已核实，重送' })
}

function receiveEastMeasure(flow, now = t(50), carrier = 'SUPP-EAST-R2') {
  return registerIntake(flow, {
    now,
    segment: 'east',
    evidenceKind: 'measure',
    sourceId: 901,
    itemTitle: '增加移动供电车',
    carrier,
    audience: 'public',
    quoteHtml: '<p>东段措施补件：<strong>移动供电车已到位并恢复供电</strong>，备用率 76%。只证明东段恢复。</p>',
    note: '东段补件已现场实收核实',
  })
}

describe('送审回执与幂等', () => {
  it('首次送交产生第 1 轮，回执保留引文与重点，普通附注只留字句', () => {
    const flow = startFirstRound()
    const round = latestRound(flow)
    expect(round.no).toBe(1)
    expect(round.state).toBe('in_review')
    expect(round.submission.quoteHtml).toContain('<strong>临时供电保障报告</strong>')
    expect(round.submission.note).toBe('请审读员重点核对措施补件')
    expect(plainTextMarkup('<p>普通<b>附注</b><script>x</script>文字</p>')).toBe('普通 附注 文字')
  })

  it('本轮重复送交只记一次', () => {
    const flow = startFirstRound()
    const again = submitRound(flow, REPORT, { now: t(1) })
    expect(again.ok).toBe(true)
    expect(again.duplicated).toBe(true)
    expect(again.data.roundNo).toBe(1)
    expect(again.flow.rounds).toHaveLength(1)
  })
})

describe('首轮共用签收单与撤回', () => {
  it('签收一张东西两段共用的指标单，重复签收幂等', () => {
    let flow = startFirstRound()
    const signed = signSharedSheet(flow)
    expect(signed.ok).toBe(true)
    flow = signed.flow
    const sheet = latestRound(flow).signOffs[0]
    expect(sheet.segments).toEqual(['east', 'west'])
    expect(sheet.signer).toBe('首轮审读员·林')
    expect(sheet.quoteHtml).toContain('<strong>临时供电备用率 76%</strong>')

    const again = signSharedSheet(flow)
    expect(again.duplicated).toBe(true)
    expect(latestRound(again.flow).signOffs).toHaveLength(1)
  })

  it('撤回后首轮封存，历史回执全部可查，状态流转为已撤回', () => {
    let flow = startFirstRound()
    flow = signSharedSheet(flow).flow
    // 首轮也登记过一条东段旧实收，证明它属于首轮历史。
    flow = registerIntake(flow, {
      now: t(15), segment: 'east', evidenceKind: 'measure', sourceId: 901,
      itemTitle: '增加移动供电车', carrier: 'SUPP-EAST-R1-OLD',
      quoteHtml: '<p>首轮旧补件</p>', note: '旧轮次',
    }).flow
    const withdrawn = withdrawFirst(flow)
    expect(withdrawn.ok).toBe(true)
    flow = withdrawn.flow
    const round1 = flow.rounds[0]
    expect(round1.state).toBe('withdrawn')
    expect(round1.withdrawal.note).toContain('西段材料未齐')
    expect(round1.signOffs).toHaveLength(1)
    expect(round1.intakes).toHaveLength(1)
    expect(deriveStatus(flow)).toBe('已撤回')
    expect(withdrawRound(flow, { now: t(21) }).ok).toBe(false)
  })
})

function deriveStatus(flow) {
  // 避免再导入一个名字冲突，直接内联同样的派生
  const r = latestRound(flow)
  return r.state === 'withdrawn' ? '已撤回' : r.state === 'approved' ? '已核准' : '待审读'
}

describe('重送后的本轮实收闸门', () => {
  it('重送产生第 2 轮；首轮旧实收不能代替本轮实收', () => {
    let flow = startFirstRound()
    flow = signSharedSheet(flow).flow
    flow = registerIntake(flow, {
      now: t(15), segment: 'east', evidenceKind: 'measure', sourceId: 901,
      itemTitle: '增加移动供电车', carrier: 'SUPP-EAST-R1-OLD', quoteHtml: '<p>旧</p>',
    }).flow
    flow = withdrawFirst(flow).flow
    const resent = resubmitSecond(flow)
    expect(resent.ok).toBe(true)
    flow = resent.flow
    const r2 = latestRound(flow)
    expect(r2.no).toBe(2)
    expect(r2.resendOf).toBe(1)
    expect(activeRound(flow).no).toBe(2)
    expect(deriveStatus(flow)).toBe('待审读')

    const eastBefore = segmentReadiness(flow, r2, 'east')
    const westBefore = segmentReadiness(flow, r2, 'west')
    expect(eastBefore.state).toBe('none')
    expect(eastBefore.blockers.join(' ')).toContain('本轮')
    expect(westBefore.blockers.join(' ')).toContain('本轮')
  })

  it('东段措施本轮实收出具回执；同一来件重复提交只记一次', () => {
    let flow = buildToResubmit()
    const received = receiveEastMeasure(flow)
    expect(received.ok).toBe(true)
    flow = received.flow
    const receipt = received.data.receipt
    expect(receipt.no).toMatch(/^RCPT-/)
    expect(receipt.segment).toBe('east')
    expect(receipt.carrier).toBe('SUPP-EAST-R2')
    expect(receipt.note).toBe('东段补件已现场实收核实')

    const duplicate = receiveEastMeasure(flow)
    expect(duplicate.ok).toBe(true)
    expect(duplicate.duplicated).toBe(true)
    expect(latestRound(duplicate.flow).intakes).toHaveLength(1)
  })

  it('只有共用签收单 + 东段本轮实收时：东段可单独核准，西段被拦截，全件核准被拒', () => {
    const flow = receiveEastMeasure(buildToResubmit()).flow
    const r2 = latestRound(flow)
    const east = segmentReadiness(flow, r2, 'east')
    const west = segmentReadiness(flow, r2, 'west')
    expect(east.state).toBe('received')
    expect(east.canApprove).toBe(true)
    expect(east.signOffIds).toContain(flow.rounds[0].signOffs[0].id)
    // 首轮共用单覆盖东段，作为东段核准依据
    expect(east.signOffs.map(s => s.sheetNo)).toContain('SIGN-REPO-0001-R1-SHARED')
    expect(west.canApprove).toBe(false)
    expect(west.blockers.join(' ')).toContain('西段')

    const all = approveFromRound(flow, { now: t(55), scope: 'all' })
    expect(all.ok).toBe(false)
    expect(all.message).toContain('不能核准全件')

    const eastApproved = approveFromRound(flow, { now: t(56), scope: 'east', approver: '值班室·周' })
    expect(eastApproved.ok).toBe(true)
    const after = eastApproved.flow
    const r2After = latestRound(after)
    expect(r2After.state).toBe('in_review') // 单独核准东段不终结本轮
    expect(deriveStatus(after)).toBe('待审读') // 整份报告仍待审
    const eastGate = issueGate(after, 'east')
    expect(eastGate.allowed).toBe(true)
    expect(eastGate.approval.scope).toBe('east')
    const westGate = issueGate(after, 'west')
    expect(westGate.allowed).toBe(false)
    expect(westGate.blockers.join(' ')).toContain('本轮')

    // 重复核准幂等
    const again = approveFromRound(after, { now: t(57), scope: 'east' })
    expect(again.duplicated).toBe(true)
    expect(latestRound(again.flow).approvals).toHaveLength(1)
  })

  it('仅实收未核准时，证据包签发入口挡住东段并给出实收回执原因', () => {
    const flow = receiveEastMeasure(buildToResubmit()).flow
    const gate = issueGate(flow, 'east')
    expect(gate.allowed).toBe(false)
    expect(gate.blockers.join(' ')).toContain('实收回执')
    expect(gate.blockers.join(' ')).toContain('不能签出东段副本')
  })

  it('东西两段都本轮齐证后可核准全件并流转为已核准', () => {
    let flow = receiveEastMeasure(buildToResubmit()).flow
    flow = registerIntake(flow, {
      now: t(51), segment: 'west', evidenceKind: 'measure', sourceId: 902,
      itemTitle: '西段移动供电车', carrier: 'SUPP-WEST-R2',
      quoteHtml: '<p>西段措施补件：<strong>西段恢复供电</strong>。</p>', note: '西段补做完成',
    }).flow
    const result = approveFromRound(flow, { now: t(60), scope: 'all' })
    expect(result.ok).toBe(true)
    flow = result.flow
    expect(latestRound(flow).state).toBe('approved')
    expect(deriveStatus(flow)).toBe('已核准')
    expect(issueGate(flow, 'all').allowed).toBe(true)
  })
})

describe('东段签收更正的两个去向分支', () => {
  function branchWithIssuedEastEdition() {
    let flow = receiveEastMeasure(buildToResubmit()).flow
    flow = approveFromRound(flow, { now: t(56), scope: 'east' }).flow
    // 证据包已实际出具第 1 版东段副本（actions 层会真正写 dossier，引擎这里只收版次引用）
    return registerCorrection(flow, {
      now: t(70), carrier: 'CORR-EAST-SIGN-01', segment: 'east',
      note: '首轮审读员撤回东段指标签收',
    }, [{ number: 1, segment: 'east' }])
  }

  it('分支一：东段已签发 → 从实际副本追办更正，回写 edition_correction 待办，原签收标记撤回', () => {
    const result = branchWithIssuedEastEdition()
    expect(result.ok).toBe(true)
    expect(result.duplicated).toBeUndefined()
    const flow = result.flow
    const correction = result.data.correction
    expect(correction.branch).toBe('edition_chase')
    expect(correction.editionNumber).toBe(1)

    const sharedSheet = flow.rounds[0].signOffs[0]
    expect(sharedSheet.withdrawnSegments).toEqual(['east'])
    expect(sharedSheet.correctionIds).toContain(correction.id)

    const todo = result.data.todo
    expect(todo.type).toBe('edition_correction')
    expect(todo.destination).toBe('/dossier')
    expect(todo.refKind).toBe('edition')
    expect(todo.refId).toBe('1')
    expect(todo.title).toContain('第 1 版东段副本')
    // 东段核准依据里引用的旧签收仍作为历史核准记录保留（不回溯改写）
    const eastApproval = latestRound(flow).approvals[0]
    expect(eastApproval.basis.signOffIds).toContain(sharedSheet.id)

    // 同一更正重复登记只记一次
    const again = registerCorrection(flow, { now: t(71), carrier: 'CORR-EAST-SIGN-01', segment: 'east' }, [{ number: 1, segment: 'east' }])
    expect(again.duplicated).toBe(true)
    expect(again.flow.corrections).toHaveLength(1)
    expect(again.flow.todos.filter(x => x.type === 'edition_correction')).toHaveLength(1)
  })

  it('分支二：东段只实收未签发 → 更正回到本轮补签待办，实收回执仍可续查，不追办副本', () => {
    const flow = receiveEastMeasure(buildToResubmit()).flow
    const result = registerCorrection(flow, {
      now: t(70), carrier: 'CORR-EAST-SIGN-02', segment: 'east',
    }, [])
    expect(result.ok).toBe(true)
    const next = result.flow
    const correction = result.data.correction
    expect(correction.branch).toBe('resign_todo')
    expect(correction.editionNumber).toBeUndefined()

    const todo = result.data.todo
    expect(todo.type).toBe('resign')
    expect(todo.roundNo).toBe(2)
    expect(todo.destination).toBe('/report-flow')
    expect(todo.detail).toContain('SUPP-EAST-R2')
    expect(todo.detail).toContain('没有已签发副本')

    // 东段措施实收回执仍然存在、可续查
    const eastReceipts = latestRound(next).intakes.filter(i => i.segment === 'east')
    expect(eastReceipts).toHaveLength(1)
    expect(eastReceipts[0].carrier).toBe('SUPP-EAST-R2')

    // 补签完成后待办与更正关闭，本轮新增东段补签单
    const resigned = resignFromTodo(next, todo.id, {
      now: t(80), signer: '审读员·林', quoteHtml: '<p>补签：<strong>东段指标复核有效</strong>。</p>',
    })
    expect(resigned.ok).toBe(true)
    const after = resigned.flow
    const closedTodo = after.todos.find(x => x.id === todo.id)
    expect(closedTodo.status).toBe('done')
    expect(after.corrections[0].status).toBe('resolved')
    const resignSheet = latestRound(after).signOffs.find(s => s.kind === 'signoff' && s.roundNo === 2 && s.sheetNo.includes('RESIGN'))
    expect(resignSheet).toBeTruthy()
    expect(resignSheet.segments).toEqual(['east'])
    // 补签后东段再次具备核准条件
    const readiness = segmentReadiness(after, latestRound(after), 'east')
    expect(readiness.canApprove).toBe(true)
  })

  it('没有进行中轮次时不能登记实收', () => {
    const flow = startFirstRound()
    const withdrawn = withdrawRound(flow, { now: t(20) }).flow
    const result = registerIntake(withdrawn, {
      segment: 'east', evidenceKind: 'measure', sourceId: 901, itemTitle: 'x',
      carrier: 'X', quoteHtml: '<p>x</p>',
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('重送')
  })
})

/** 构造到「第 2 轮已重送、共用签收单在首轮」的标准起点。 */
function buildToResubmit() {
  let flow = startFirstRound()
  flow = signSharedSheet(flow).flow
  flow = withdrawFirst(flow).flow
  flow = resubmitSecond(flow).flow
  return flow
}

it('emptyFlow 形状完整', () => {
  const flow = emptyFlow('X')
  expect(flow.rounds).toEqual([])
  expect(flow.todos).toEqual([])
  expect(flow.corrections).toEqual([])
  expect(flow.attempts).toEqual([])
})

describe('JSON 来件整批轮次实收', () => {
  it('同一 carrier 多条目一次登记；重复整批只记一次', () => {
    let flow = buildToResubmit()
    const batch = registerIntakeBatch(flow, {
      now: t(52),
      carrier: 'IN-EAST-R2',
      operator: '来件登记',
      items: [
        { segment: 'east', evidenceKind: 'measure', sourceId: 901, itemTitle: '增加移动供电车', quoteHtml: '<p>东段 <strong>恢复</strong></p>', audience: 'public' },
        { segment: 'east', evidenceKind: 'indicator', sourceId: 901, itemTitle: '临时供电备用率', quoteHtml: '<p>备用率 76%</p>', audience: 'review', note: '指标补件' },
      ],
    })
    expect(batch.ok).toBe(true)
    expect(batch.data.receipts).toHaveLength(2)
    flow = batch.flow
    expect(latestRound(flow).intakeBatches).toHaveLength(1)
    expect(latestRound(flow).intakes).toHaveLength(2)

    const again = registerIntakeBatch(flow, {
      now: t(53), carrier: 'IN-EAST-R2',
      items: [
        { segment: 'east', evidenceKind: 'measure', sourceId: 901, itemTitle: 'x', quoteHtml: '<p>重复</p>' },
      ],
    })
    expect(again.duplicated).toBe(true)
    expect(latestRound(again.flow).intakes).toHaveLength(2)
    expect(latestRound(again.flow).intakeBatches).toHaveLength(1)
  })

  it('无进行中轮次时整批登记被拒', () => {
    const flow = startFirstRound()
    const withdrawn = withdrawRound(flow, { now: t(20) }).flow
    const result = registerIntakeBatch(withdrawn, {
      carrier: 'B1',
      items: [{ segment: 'west', evidenceKind: 'measure', sourceId: 902, itemTitle: 'x', quoteHtml: '<p>x</p>' }],
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('重送')
  })
})
