<template>
  <section class="round-intake" data-testid="round-intake" :data-report="report">
    <header class="ri-head">
      <h3>按轮次实收补件</h3>
      <p class="ri-round" :data-testid="`round-context-${report}`">
        <template v-if="current">
          当前办理轮次：<strong>第 {{ current.no }} 轮</strong>（{{ roundStateLabel(current.state) }}）
          <span v-if="current.resendOf"> · 由第 {{ current.resendOf }} 轮撤回后重送</span>
        </template>
        <template v-else>
          当前没有审读中的轮次。请先在
          <RouterLink :to="`/report-flow?report=${encodeURIComponent(report)}`">报告送审流转台</RouterLink>
          送交审读或重送；旧轮次回执不能代替本轮实收。
        </template>
      </p>
    </header>

    <form class="ri-form" @submit.prevent="submit">
      <label>所属区段
        <select v-model="segment" data-testid="intake-segment">
          <option value="east">东段</option>
          <option value="west">西段</option>
        </select>
      </label>
      <label>证据类型
        <select v-model="kind" data-testid="intake-kind" @change="source = ''">
          <option v-for="(item, name) in evidenceKinds" :key="name" :value="name">{{ item.label }}</option>
        </select>
      </label>
      <label>来源条目
        <select v-model="source" data-testid="intake-source" required>
          <option value="">选择同报告条目</option>
          <option v-for="row in availableRows" :key="row.id" :value="String(row.id)">
            {{ row[evidenceKinds[kind].title] }} · {{ row[evidenceKinds[kind].detail] }}
          </option>
        </select>
      </label>
      <label>来件/补件编号
        <input v-model="carrier" data-testid="intake-carrier" placeholder="如 SUPP-EAST-R2" required />
      </label>
      <label>使用范围
        <select v-model="audience" data-testid="intake-audience">
          <option value="public">公开副本</option>
          <option value="review">内部复核</option>
        </select>
      </label>
      <label>补件引文（支持段落与重点标记）
        <textarea v-model="quote" data-testid="intake-quote" rows="3" placeholder="&lt;p&gt;…&lt;strong&gt;重点&lt;/strong&gt;…&lt;/p&gt;"></textarea>
      </label>
      <label>普通附注（只留存字句，不保留标记）
        <input v-model="note" data-testid="intake-note" placeholder="现场核实情况等普通说明" />
      </label>
      <div class="ri-actions">
        <button class="btn" type="button" data-testid="intake-example" @click="fillExample">填入东段措施示例</button>
        <button class="btn primary" type="submit" data-testid="intake-submit" :disabled="!current">实收补件（记本轮回执）</button>
      </div>
    </form>
    <p role="status" class="ri-message" :class="{ error: !lastOk }" data-testid="intake-message">{{ message }}</p>

    <div class="ri-receipts" aria-label="轮次实收回执">
      <h4>本轮实收回执</h4>
      <p v-if="!currentReceipts.length" class="ri-empty">本轮还没有实收回执。审读员在此实收补件后，报告编辑才能从本轮核准对应区段。</p>
      <article
        v-for="item in currentReceipts"
        :key="item.id"
        class="ri-receipt-card"
        :data-testid="`intake-receipt-${item.no}`"
        :data-segment="item.segment"
      >
        <div class="ri-receipt-head">
          <span class="seg-badge" :class="item.segment">{{ segmentLabel(item.segment) }}</span>
          <strong>{{ item.no }}</strong>
          <span>{{ evidenceKinds[item.evidenceKind].label }} · {{ item.carrier }}</span>
          <span class="ri-time">{{ formatTime(item.at) }}</span>
        </div>
        <h5>{{ item.itemTitle }}</h5>
        <DossierContent :body="item.quoteHtml ?? ''" audience="review" />
        <p v-if="item.note" class="ri-note">附注：{{ item.note }}</p>
      </article>
    </div>

    <details v-if="historyRounds.length" class="ri-history" data-testid="intake-history">
      <summary>历史轮次实收记录（首轮历史回执仍可查）</summary>
      <div v-for="round in historyRounds" :key="round.no" class="ri-history-round">
        <h5>第 {{ round.no }} 轮 · {{ roundStateLabel(round.state) }}</h5>
        <p v-if="!round.intakes.length" class="ri-empty">该轮无实收记录。</p>
        <article v-for="item in round.intakes" :key="item.id" class="ri-receipt-card compact" :data-segment="item.segment">
          <div class="ri-receipt-head">
            <span class="seg-badge" :class="item.segment">{{ segmentLabel(item.segment) }}</span>
            <strong>{{ item.no }}</strong>
            <span>{{ item.carrier }} · {{ evidenceKinds[item.evidenceKind].label }}</span>
          </div>
          <DossierContent :body="item.quoteHtml ?? ''" audience="review" />
          <p v-if="item.note" class="ri-note">附注：{{ item.note }}</p>
        </article>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { evidenceKinds, type EvidenceKind } from '@/dossier/records'
import {
  ROUND_STATE_LABELS,
  SEGMENT_LABELS,
  activeRound,
  type IntakeReceipt,
  type ReportFlow,
  type Round,
  type SegmentId,
} from '@/domain/review-flow'
import { loadReportFlow, receiveRoundIntake } from '@/review/actions'

const props = defineProps<{ report: string }>()
const emit = defineEmits<{ changed: [] }>()

const flow = ref<ReportFlow>(loadReportFlow(props.report))
const segment = ref<SegmentId>('east')
const kind = ref<EvidenceKind>('measure')
const source = ref('')
const carrier = ref('')
const audience = ref<'review' | 'public'>('public')
const quote = ref('')
const note = ref('')
const message = ref('')
const lastOk = ref(true)

const reports = listRows('report')
const availableRows = computed(() =>
  listRows(kind.value).filter(row => String(row['报告编号'] ?? '') === props.report),
)
const current = computed<Round | undefined>(() => activeRound(flow.value))
const currentReceipts = computed<IntakeReceipt[]>(() => current.value?.intakes ?? [])
const historyRounds = computed<Round[]>(() =>
  flow.value.rounds.filter(round => round.no !== current.value?.no && round.intakes.length > 0),
)

watch(() => props.report, (value) => {
  flow.value = loadReportFlow(value)
  source.value = ''
  message.value = ''
})

function refresh() {
  flow.value = loadReportFlow(props.report)
}

function segmentLabel(value: SegmentId) {
  return SEGMENT_LABELS[value]
}
function roundStateLabel(state: Round['state']) {
  return ROUND_STATE_LABELS[state]
}
function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}

function fillExample() {
  segment.value = 'east'
  kind.value = 'measure'
  const row = availableRows.value.find(item => Number(item.id) === 901) ?? availableRows.value[0]
  source.value = row ? String(row.id) : ''
  carrier.value = 'SUPP-EAST-02'
  audience.value = 'public'
  quote.value = '<p>东段措施补件核实：<strong>移动供电车已到位并恢复供电</strong>，备用率 76%。本补件只证明东段恢复。</p>'
  note.value = '东段补件已现场实收核实；西段措施仍待补做。'
  message.value = ''
}

function submit() {
  const row = availableRows.value.find(item => String(item.id) === source.value)
  if (!row) {
    lastOk.value = false
    message.value = '请选择同报告的来源条目。'
    return
  }
  const result = receiveRoundIntake(props.report, {
    segment: segment.value,
    evidenceKind: kind.value,
    sourceId: Number(row.id),
    itemTitle: String(row[evidenceKinds[kind.value].title] || `记录 ${row.id}`),
    carrier: carrier.value,
    quoteHtml: quote.value,
    audience: audience.value,
    note: note.value,
  })
  lastOk.value = result.ok
  message.value = result.message
  if (result.ok) {
    quote.value = ''
    note.value = ''
    carrier.value = ''
    source.value = ''
    refresh()
    emit('changed')
  }
}

defineExpose({ refresh })
</script>

<style scoped>
.round-intake { border: 1px solid var(--border); border-radius: 12px; background: #fff; padding: 16px; margin: 14px 0; display: grid; gap: 10px; }
.ri-head h3 { margin: 0; font-size: 17px; }
.ri-round { margin: 4px 0 0; font-size: 13px; color: var(--muted); line-height: 1.6; }
.ri-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 14px; }
.ri-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.ri-form select, .ri-form input, .ri-form textarea { font: inherit; padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; }
.ri-form textarea { grid-column: 1 / -1; min-height: 64px; }
.ri-actions { grid-column: 1 / -1; display: flex; gap: 10px; flex-wrap: wrap; }
.ri-message { margin: 0; font-size: 13px; min-height: 1.2em; }
.ri-message.error { color: #b42318; }
.ri-receipts h4, .ri-history h4 { margin: 6px 0; font-size: 14px; }
.ri-empty { color: var(--muted); font-size: 13px; margin: 4px 0; }
.ri-receipt-card { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin: 8px 0; background: #fafcf9; }
.ri-receipt-card.compact { background: #f6f8f5; }
.ri-receipt-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; color: #344e40; }
.ri-receipt-head h5, .ri-receipt-card h5 { margin: 6px 0 4px; font-size: 14px; }
.ri-time { color: var(--muted); margin-left: auto; }
.ri-note { font-size: 12px; color: var(--muted); margin: 6px 0 0; }
.seg-badge { display: inline-block; border-radius: 999px; padding: 1px 10px; font-size: 12px; font-weight: 700; color: #fff; }
.seg-badge.east { background: #1f6feb; }
.seg-badge.west { background: #9a6700; }
.ri-history { margin-top: 8px; }
.ri-history summary { cursor: pointer; font-size: 13px; font-weight: 600; padding: 6px 0; }
.ri-history-round { border-top: 1px dashed var(--border); padding-top: 8px; margin-top: 8px; }
</style>
