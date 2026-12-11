<template>
  <section class="page report-flow" data-testid="report-flow-page">
    <header class="page-head">
      <div>
        <h2>报告送审流转台</h2>
        <p class="page-desc">
          报告送审、撤回与重送按轮次流转；证据包实收、区段核准、副本更正回写到这里的待办。
          交班不另选办理范围，接班人重进即可查到补签或更正去向。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/dossier">打开报告证据包实收/签发</RouterLink>
        <RouterLink class="btn" to="/report">返回报告编辑列表</RouterLink>
      </div>
    </header>

    <label class="filter-item flow-report-picker">报告编号
      <select v-model="report" data-testid="flow-report-select" @change="reload">
        <option v-for="row in reports" :key="row.id" :value="String(row['报告编号'])">
          {{ row['报告编号'] }} · {{ row['报告标题'] }}
        </option>
      </select>
    </label>

    <div class="flow-banner" data-testid="flow-status-banner" :data-report-status="reportRow?.status ?? ''">
      <div class="flow-banner-item"><span>报告编辑状态</span><strong>{{ reportRow?.status ?? '—' }}</strong></div>
      <div class="flow-banner-item"><span>当前轮次</span><strong>{{ current ? `第 ${current.no} 轮 · ${roundStateLabel(current.state)}` : '无进行中轮次' }}</strong></div>
      <div class="flow-banner-item">
        <span>东段</span>
        <strong class="seg-state" :class="eastReadiness.state">{{ segmentStateLabel(eastReadiness.state) }}</strong>
      </div>
      <div class="flow-banner-item">
        <span>西段</span>
        <strong class="seg-state" :class="westReadiness.state">{{ segmentStateLabel(westReadiness.state) }}</strong>
      </div>
      <div class="flow-banner-item"><span>未结待办</span><strong data-testid="flow-open-todo-count">{{ openTodos.length }}</strong></div>
      <button class="btn ghost" type="button" data-testid="btn-reset-flow" @click="resetFlow">重置本报告流转</button>
    </div>

    <p role="status" class="flow-message" :class="{ error: !lastOk }" data-testid="flow-message">{{ message }}</p>

    <!-- 送审 / 重送 -->
    <section v-if="!current" class="flow-card" data-testid="submit-card">
      <h3>{{ latestWithdrawn ? `第 ${latestRoundNo} 轮已撤回 —— 可重送` : '送交审读（首轮）' }}</h3>
      <p class="flow-hint">
        {{ latestWithdrawn
          ? '重送开启新一轮；首轮签收单、实收回执与撤回回执仍可查，但旧轮次操作不能代替本轮实收。'
          : '经办人从报告编辑送交审读，审读员随后到报告证据包按本轮、按区段实收补件。' }}
      </p>
      <div class="flow-inline-form">
        <label>送审/重送引文（保留引文与重点，可选）
          <textarea v-model="submitQuote" data-testid="submit-quote" rows="2" placeholder="留空使用默认送审引文；可写 &lt;strong&gt;重点&lt;/strong&gt;"></textarea>
        </label>
        <label>普通附注（只留下字句，可选）
          <input v-model="submitNote" data-testid="submit-note" placeholder="普通说明，标记会被去除" />
        </label>
        <button class="btn primary" type="button" data-testid="btn-submit-review" @click="doSubmit">
          {{ latestWithdrawn ? `重送（开启第 ${latestRoundNo + 1} 轮）` : '送交审读' }}
        </button>
      </div>
    </section>

    <!-- 本轮操作 -->
    <section v-else class="flow-card" data-testid="active-round-card">
      <h3>第 {{ current.no }} 轮办理（{{ roundStateLabel(current.state) }}）</h3>
      <div class="flow-action-grid">
        <div class="flow-action-block">
          <h4>① 审读员签收指标单</h4>
          <p class="flow-hint">首轮场景为东西两段共用的指标签收单；补签时由待办发起、只签对应区段。</p>
          <button class="btn" type="button" data-testid="btn-sign-open" @click="signFormOpen = !signFormOpen">
            {{ signFormOpen ? '收起签收表单' : '签收指标签收单' }}
          </button>
          <div v-if="signFormOpen" class="flow-subform" data-testid="sign-form">
            <label>签收人 <input v-model="signer" data-testid="sign-signer" /></label>
            <label>指标来源条目
              <select v-model="signSource" data-testid="sign-source">
                <option value="">使用默认指标引文</option>
                <option v-for="row in indicatorRows" :key="row.id" :value="String(row.id)">
                  {{ row['指标名称'] }} · {{ row['当前数值'] }}
                </option>
              </select>
            </label>
            <label>覆盖区段
              <span class="check-row">
                <label><input type="checkbox" v-model="signEast" data-testid="sign-seg-east" /> 东段</label>
                <label><input type="checkbox" v-model="signWest" data-testid="sign-seg-west" /> 西段</label>
              </span>
            </label>
            <label>签收引文（保留重点）
              <textarea v-model="signQuote" data-testid="sign-quote" rows="3"></textarea>
            </label>
            <label>普通附注 <input v-model="signNote" data-testid="sign-note" /></label>
            <div class="flow-subform-actions">
              <button class="btn primary" type="button" data-testid="btn-sign-confirm" @click="doSign">确认签收</button>
              <button class="btn" type="button" @click="fillSignExample">填入共用单示例</button>
            </div>
          </div>
        </div>

        <div class="flow-action-block">
          <h4>② 证据包实收补件</h4>
          <p class="flow-hint">审读员到报告证据包按轮次实收；同一来件本轮重复提交只记一次。</p>
          <RouterLink class="btn" :to="`/dossier?report=${encodeURIComponent(report)}`" data-testid="link-to-intake">
            到报告证据包实收补件
          </RouterLink>
          <p class="flow-hint">本轮已实收：东段 {{ eastReadiness.intakeIds.length }} 条 · 西段 {{ westReadiness.intakeIds.length }} 条</p>
        </div>

        <div class="flow-action-block">
          <h4>③ 从本轮点核准</h4>
          <p class="flow-hint">核准决定证据包能否实际签出对应区段副本；措施材料未齐证时全件核准会被拦截。</p>
          <div class="approve-buttons">
            <button
              class="btn primary"
              type="button"
              data-testid="btn-approve-east"
              :disabled="!eastReadiness.canApprove || eastReadiness.state === 'approved'"
              :title="eastReadiness.blockers.join(' ')"
              @click="doApprove('east')"
            >核准东段{{ eastReadiness.state === 'approved' ? '（已核准）' : '' }}</button>
            <button
              class="btn primary"
              type="button"
              data-testid="btn-approve-west"
              :disabled="!westReadiness.canApprove || westReadiness.state === 'approved'"
              :title="westReadiness.blockers.join(' ')"
              @click="doApprove('west')"
            >核准西段{{ westReadiness.state === 'approved' ? '（已核准）' : '' }}</button>
            <button
              class="btn primary"
              type="button"
              data-testid="btn-approve-all"
              :disabled="!allCanApprove"
              :title="allBlockers"
              @click="doApprove('all')"
            >核准全件报告</button>
          </div>
          <ul class="blocker-list" v-if="eastReadiness.blockers.length || westReadiness.blockers.length">
            <li v-for="(b, i) in [...eastReadiness.blockers, ...westReadiness.blockers]" :key="`b-${i}`">{{ b }}</li>
          </ul>
        </div>

        <div class="flow-action-block">
          <h4>④ 撤回本轮</h4>
          <p class="flow-hint">撤回后轮次封存，首轮历史回执仍可查；之后用上方重送开启新一轮。</p>
          <button v-if="!withdrawOpen" class="btn" type="button" data-testid="btn-withdraw-open" @click="withdrawOpen = true">撤回本轮</button>
          <div v-else class="flow-subform" data-testid="withdraw-form">
            <label>撤回原因/普通附注 <input v-model="withdrawReason" data-testid="withdraw-reason" placeholder="如：西段材料待补，先撤回" /></label>
            <div class="flow-subform-actions">
              <button class="btn" type="button" data-testid="btn-withdraw-cancel" @click="withdrawOpen = false">取消</button>
              <button class="btn danger" type="button" data-testid="btn-withdraw-confirm" @click="doWithdraw">确认撤回</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 更正登记（与证据包共用同一面板） -->
    <CorrectionPanel :report="report" @changed="reload" />

    <!-- 待办回写 -->
    <section class="flow-card" data-testid="todo-panel">
      <h3>报告编辑待办（证据包实收与副本更正回写）</h3>
      <p v-if="!todos.length" class="flow-empty">暂无待办。实收、核准与更正的去向都会出现在这里，刷新或重开浏览器仍在。</p>
      <article v-for="todo in todos" :key="todo.id" class="todo-card" :class="{ done: todo.status === 'done' }" :data-testid="`todo-card-${todo.id}`">
        <div class="todo-head">
          <span class="todo-type" :class="todo.type">{{ todoTypeLabel(todo.type) }}</span>
          <strong>{{ todo.title }}</strong>
          <span class="todo-round">第 {{ todo.roundNo }} 轮</span>
          <span class="todo-status">{{ todo.status === 'open' ? '待处理' : '已处理' }}</span>
        </div>
        <p class="todo-detail">{{ todo.detail }}</p>
        <div class="todo-actions">
          <RouterLink class="btn" :to="todo.destination" :data-testid="`todo-dest-${todo.id}`">{{ todo.linkLabel }}</RouterLink>
          <button v-if="todo.type === 'resign' && todo.status === 'open'" class="btn primary" type="button" :data-testid="`btn-resign-${todo.id}`" @click="openResign(todo.id)">本轮补签</button>
          <button v-if="todo.status === 'open'" class="btn" type="button" :data-testid="`btn-todo-done-${todo.id}`" @click="doComplete(todo.id)">标记已处理</button>
        </div>
        <div v-if="resignTodoId === todo.id" class="flow-subform" data-testid="resign-form">
          <label>补签人 <input v-model="resignSigner" data-testid="resign-signer" /></label>
          <label>补签引文（保留重点）
            <textarea v-model="resignQuote" data-testid="resign-quote" rows="2"></textarea>
          </label>
          <button class="btn primary" type="button" data-testid="btn-resign-confirm" @click="doResign(todo.id)">确认补签并关闭待办</button>
        </div>
      </article>
    </section>

    <!-- 轮次与回执历史 -->
    <section class="flow-card" data-testid="round-history">
      <h3>轮次记录与回执（首轮历史回执仍可查）</h3>
      <p v-if="!flow.rounds.length" class="flow-empty">还没有轮次记录。</p>
      <article v-for="round in [...flow.rounds].reverse()" :key="round.no" class="round-card" :data-testid="`round-card-${round.no}`" :data-state="round.state">
        <header class="round-head">
          <h4>第 {{ round.no }} 轮</h4>
          <span class="round-state" :data-testid="`round-state-${round.no}`">{{ roundStateLabel(round.state) }}</span>
          <span class="ri-time">{{ formatTime(round.openedAt) }} 开启</span>
          <span v-if="round.closedAt" class="ri-time">{{ formatTime(round.closedAt) }} 封存</span>
        </header>

        <ReceiptCard :receipt="round.submission" :title-prefix="round.no === 1 ? '送审' : '重送'" />
        <ReceiptCard v-if="round.withdrawal" :receipt="round.withdrawal" />

        <div v-if="round.signOffs.length" class="receipt-group" data-testid="signoff-group">
          <h5>指标签收单</h5>
          <ReceiptCard
            v-for="sheet in round.signOffs"
            :key="sheet.id"
            :receipt="sheet"
            :extra="signOffExtra(sheet)"
          />
        </div>

        <div v-if="round.intakes.length" class="receipt-group" data-testid="intake-group">
          <h5>本轮实收回执（按区段）</h5>
          <ReceiptCard v-for="item in round.intakes" :key="item.id" :receipt="item">
            <template #meta>
              <span class="seg-badge" :class="item.segment">{{ segmentLabel(item.segment) }}</span>
              <span>{{ evidenceKinds[item.evidenceKind].label }} · 来源 #{{ item.sourceId }} · 来件 {{ item.carrier }}</span>
            </template>
          </ReceiptCard>
        </div>

        <div v-if="round.approvals.length" class="receipt-group" data-testid="approval-group">
          <h5>核准回执</h5>
          <ReceiptCard v-for="approval in round.approvals" :key="approval.id" :receipt="approval">
            <template #meta>
              <span class="approval-scope">{{ approval.scope === 'all' ? '全件核准' : `${segmentLabel(approval.scope)}核准` }}</span>
              <span>核准人 {{ approval.approver }} · 依据签收 {{ approval.basis.signOffIds.length }} 份 / 实收 {{ approval.basis.intakeIds.length }} 条</span>
            </template>
          </ReceiptCard>
        </div>
      </article>

      <div v-if="flow.corrections.length" class="receipt-group" data-testid="correction-history">
        <h3>更正去向记录</h3>
        <article v-for="correction in flow.corrections" :key="correction.id" class="correction-card" :data-testid="`correction-card-${correction.id}`">
          <div class="todo-head">
            <span class="todo-type" :class="correction.branch">{{ correction.branch === 'edition_chase' ? '副本追办' : '本轮补签' }}</span>
            <strong>{{ correction.title }}</strong>
            <span class="todo-status">{{ correction.status === 'resolved' ? '已处理' : '待处理' }}</span>
          </div>
          <p class="todo-detail">{{ correction.note }}</p>
          <p class="flow-hint">
            去向：
            <RouterLink v-if="correction.branch === 'edition_chase'" :to="`/dossier?report=${encodeURIComponent(report)}&edition=${correction.editionNumber}`">
              第 {{ correction.editionNumber }} 版{{ segmentLabel(correction.segment) }}副本追办（原副本原样可查）
            </RouterLink>
            <RouterLink v-else :to="`/report-flow?report=${encodeURIComponent(report)}`">
              第 {{ correction.sourceRoundNo }} 轮签收更正 → 本轮补签待办
            </RouterLink>
            · 更正编号 {{ correction.carrier }}
          </p>
        </article>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import ReceiptCard from './ReceiptCard.vue'
import CorrectionPanel from './CorrectionPanel.vue'
import { evidenceKinds } from '@/dossier/records'
import {
  ROUND_STATE_LABELS,
  SEGMENT_LABELS,
  activeRound,
  segmentReadiness,
  type FlowTodo,
  type ReportFlow,
  type SegmentId,
  type SignOff,
} from '@/domain/review-flow'
import {
  approveReportAll,
  approveReportSegment,
  completeFlowTodo,
  loadReportFlow,
  resignTodo,
  resetReportFlow,
  signReportSheet,
  submitReportReview,
  withdrawReportRound,
} from '@/review/actions'

const route = useRoute()
const reports = listRows('report')
const initialReport = String(route.query.report ?? reports[0]?.['报告编号'] ?? 'REPO-0001')
const report = ref(initialReport)
const flow = ref<ReportFlow>(loadReportFlow(report.value))
const message = ref('')
const lastOk = ref(true)

const submitQuote = ref('')
const submitNote = ref('')
const withdrawOpen = ref(false)
const withdrawReason = ref('')
const signFormOpen = ref(false)
const signer = ref('审读员')
const signSource = ref('')
const signQuote = ref('')
const signNote = ref('')
const signEast = ref(true)
const signWest = ref(true)
const resignTodoId = ref('')
const resignSigner = ref('审读员')
const resignQuote = ref('<p>东段指标补签：<strong>临时供电备用率 76%</strong>，本轮补签确认。</p>')

const reportRow = computed(() => {
  // flow 每次动作后整体替换，借它触发本计算重算，从而读到 local-store 中回写的报告状态。
  void flow.value.updatedAt
  return listRows('report').find(row => String(row['报告编号']) === report.value)
})
const current = computed(() => activeRound(flow.value))
const latestRoundNo = computed(() => flow.value.rounds[flow.value.rounds.length - 1]?.no ?? 0)
const latestWithdrawn = computed(() => flow.value.rounds.at(-1)?.state === 'withdrawn')
const eastReadiness = computed(() => segmentReadiness(flow.value, current.value, 'east'))
const westReadiness = computed(() => segmentReadiness(flow.value, current.value, 'west'))
const allCanApprove = computed(() => eastReadiness.value.canApprove && westReadiness.value.canApprove && current.value !== undefined)
const allBlockers = computed(() => [...eastReadiness.value.blockers, ...westReadiness.value.blockers].join(' ') || '东西两段均齐证后可核准全件。')
const todos = computed<FlowTodo[]>(() => [...flow.value.todos].reverse())
const openTodos = computed(() => flow.value.todos.filter(todo => todo.status === 'open'))
const indicatorRows = computed(() => listRows('indicator').filter(row => String(row['报告编号'] ?? '') === report.value && Number(row.id) >= 900))

function reload() {
  flow.value = loadReportFlow(report.value)
  message.value = ''
}

function setMessage(result: { ok: boolean; message: string }) {
  lastOk.value = result.ok
  message.value = result.message
  flow.value = loadReportFlow(report.value)
}

function segmentLabel(value: SegmentId) {
  return SEGMENT_LABELS[value]
}
function roundStateLabel(state: keyof typeof ROUND_STATE_LABELS) {
  return ROUND_STATE_LABELS[state]
}
function segmentStateLabel(state: string) {
  return ({ none: '本轮未受理', received: '已实收·待核准', approved: '已核准' } as Record<string, string>)[state] ?? state
}
function todoTypeLabel(type: FlowTodo['type']) {
  return ({ resign: '本轮补签', edition_correction: '副本更正追办', missing_material: '材料待补', info: '流转提醒' } as Record<string, string>)[type]
}
function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}
function signOffExtra(sheet: SignOff): string {
  const segments = sheet.segments.map(segmentLabel).join('、')
  const withdrawn = sheet.withdrawnSegments.map(segmentLabel).join('、')
  return `签收人 ${sheet.signer} · 单号 ${sheet.sheetNo} · 覆盖 ${segments}${withdrawn ? ` · 已更正撤回：${withdrawn}` : ''}`
}

function doSubmit() {
  const result = submitReportReview(report.value, { quoteHtml: submitQuote.value || undefined, note: submitNote.value || undefined })
  setMessage(result)
  if (result.ok) {
    submitQuote.value = ''
    submitNote.value = ''
  }
}

function doWithdraw() {
  const result = withdrawReportRound(report.value, { reason: withdrawReason.value || undefined })
  setMessage(result)
  if (result.ok) {
    withdrawOpen.value = false
    withdrawReason.value = ''
  }
}

function fillSignExample() {
  signEast.value = true
  signWest.value = true
  signSource.value = String(indicatorRows.value[0]?.id ?? 901)
  signer.value = '首轮审读员'
  signQuote.value = '<p>指标签收单：<strong>临时供电备用率 76%</strong>，东西两段共用本单，签收确认。</p>'
  signNote.value = '首轮现场指标核对一致。'
}

function doSign() {
  const segments = [
    ...(signEast.value ? (['east'] as SegmentId[]) : []),
    ...(signWest.value ? (['west'] as SegmentId[]) : []),
  ]
  if (!segments.length) {
    lastOk.value = false
    message.value = '请至少选择一个覆盖区段。'
    return
  }
  const sourceRow = indicatorRows.value.find(row => String(row.id) === signSource.value)
  const quote = signQuote.value || (sourceRow
    ? `<p>指标签收：<strong>${sourceRow['指标名称']} ${sourceRow['当前数值']}</strong>，覆盖${segments.map(segmentLabel).join('、')}。</p>`
    : undefined)
  const result = signReportSheet(report.value, {
    signer: signer.value || '审读员',
    segments,
    quoteHtml: quote,
    note: signNote.value || undefined,
  })
  setMessage(result)
  if (result.ok && !result.duplicated) signFormOpen.value = false
}

function doApprove(scope: SegmentId | 'all') {
  const result = scope === 'all' ? approveReportAll(report.value) : approveReportSegment(report.value, scope)
  setMessage(result)
}

function openResign(todoId: string) {
  resignTodoId.value = resignTodoId.value === todoId ? '' : todoId
}

function doResign(todoId: string) {
  const result = resignTodo(report.value, todoId, { signer: resignSigner.value || '审读员', quoteHtml: resignQuote.value || undefined })
  setMessage(result)
  if (result.ok) resignTodoId.value = ''
}

function doComplete(todoId: string) {
  setMessage(completeFlowTodo(report.value, todoId))
}

function resetFlow() {
  if (!window.confirm(`确定清空 ${report.value} 的轮次流转记录吗？（业务条目与证据包不受影响）`)) return
  const result = resetReportFlow(report.value)
  setMessage(result)
  signFormOpen.value = false
  withdrawOpen.value = false
  resignTodoId.value = ''
}
</script>

<style scoped>
.report-flow { display: grid; gap: 14px; }
.flow-report-picker { max-width: 34rem; }
.flow-banner { display: flex; flex-wrap: wrap; gap: 12px; align-items: stretch; background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; }
.flow-banner-item { display: grid; gap: 2px; padding-right: 18px; border-right: 1px dashed var(--border); min-width: 120px; }
.flow-banner-item span { font-size: 12px; color: var(--muted); }
.flow-banner-item strong { font-size: 15px; }
.flow-banner .btn { margin-left: auto; align-self: center; }
.seg-state.east, .seg-state.west { font-size: 14px; }
.seg-state.approved { color: #16794c; }
.seg-state.received { color: #9a6700; }
.seg-state.none { color: var(--muted); }
.flow-message { margin: 0; font-size: 13px; min-height: 1.4em; }
.flow-message.error { color: #b42318; }
.flow-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; display: grid; gap: 10px; }
.flow-card h3 { margin: 0; font-size: 17px; }
.flow-card h4 { margin: 0; font-size: 14px; }
.flow-hint { margin: 0; font-size: 12.5px; color: var(--muted); line-height: 1.7; }
.flow-empty { color: var(--muted); font-size: 13px; margin: 4px 0; }
.flow-inline-form, .flow-subform { display: grid; gap: 8px; }
.flow-inline-form { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: end; }
.flow-inline-form label, .flow-subform label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.flow-inline-form textarea, .flow-inline-form input, .flow-subform input, .flow-subform textarea, .flow-subform select { font: inherit; padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; }
.flow-inline-form .btn { justify-self: start; }
.flow-subform { border: 1px dashed var(--border); border-radius: 8px; padding: 10px; background: #fafcf9; margin-top: 8px; }
.flow-subform-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.check-row { display: flex; gap: 16px; }
.check-row label { flex-direction: row; align-items: center; gap: 6px; color: #192e27; font-size: 13px; }
.btn.danger { background: #b42318; border-color: #b42318; color: #fff; }
.flow-action-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.flow-action-block { border: 1px solid var(--border); border-radius: 10px; padding: 12px; display: grid; gap: 8px; align-content: start; background: #fbfdfb; }
.approve-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.blocker-list { margin: 0; padding-left: 18px; font-size: 12px; color: #8a5a00; display: grid; gap: 2px; }
.todo-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin: 8px 0; display: grid; gap: 6px; background: #fffdf5; }
.todo-card.done { background: #f4f6f4; opacity: .78; }
.todo-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; }
.todo-round, .todo-status { font-size: 12px; color: var(--muted); }
.todo-status { margin-left: auto; }
.todo-type { border-radius: 999px; padding: 1px 10px; font-size: 12px; font-weight: 700; color: #fff; background: #50665e; }
.todo-type.resign { background: #9a6700; }
.todo-type.edition_correction { background: #b42318; }
.todo-type.missing_material { background: #1f6feb; }
.todo-detail { margin: 0; font-size: 13px; line-height: 1.7; color: #344e40; }
.todo-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.round-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin: 10px 0; display: grid; gap: 8px; background: #fbfdfb; }
.round-card[data-state="withdrawn"] { border-left: 4px solid #9a6700; }
.round-card[data-state="approved"] { border-left: 4px solid #16794c; }
.round-card[data-state="in_review"] { border-left: 4px solid #1f6feb; }
.round-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.round-head h4 { font-size: 16px; }
.round-state { font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 10px; background: #e6ede7; color: #344e40; }
.ri-time { font-size: 12px; color: var(--muted); }
.receipt-group { display: grid; gap: 6px; }
.receipt-group h5 { margin: 6px 0 0; font-size: 13px; color: #344e40; }
.correction-card { border: 1px solid #e7c9c5; background: #fdf7f6; border-radius: 10px; padding: 12px; margin: 8px 0; display: grid; gap: 6px; }
.seg-badge { display: inline-block; border-radius: 999px; padding: 1px 10px; font-size: 12px; font-weight: 700; color: #fff; }
.seg-badge.east { background: #1f6feb; }
.seg-badge.west { background: #9a6700; }
.approval-scope { font-weight: 700; color: #16794c; }
</style>
