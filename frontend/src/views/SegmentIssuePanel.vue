<template>
  <section class="segment-issue" data-testid="segment-issue" :data-report="report">
    <h3>区段公开副本签发（核准闸门）</h3>
    <p class="si-desc">
      核准决定签发入口能否实际出件：只有本轮区段核准依据才能签出对应区段副本；
      仅实收回执不能签发。交班不另选办理范围，范围由本轮受理与核准状态决定。
    </p>
    <div class="si-cards">
      <article v-for="target in targets" :key="target.key" class="si-card" :class="{ ready: gateOf(target.key).allowed }" :data-testid="`issue-card-${target.key}`">
        <h4>{{ target.label }}</h4>
        <p class="si-status" :data-testid="`issue-status-${target.key}`">{{ statusText(target.key) }}</p>
        <ul v-if="!gateOf(target.key).allowed" class="si-blockers">
          <li v-for="(blocker, idx) in gateOf(target.key).blockers" :key="idx">{{ blocker }}</li>
        </ul>
        <div class="si-buttons">
          <button
            v-if="target.key !== 'all' && segmentState(target.key) === 'received'"
            class="btn"
            type="button"
            :data-testid="`approve-${target.key}`"
            @click="approveSegment(target.key)"
          >核准{{ target.key === 'east' ? '东段' : '西段' }}</button>
          <button
            class="btn primary"
            type="button"
            :data-testid="`issue-${target.key}`"
            :disabled="busy === target.key"
            :title="gateOf(target.key).allowed ? '' : gateOf(target.key).blockers.join(' ')"
            @click="issue(target.key)"
          >
            {{ busy === target.key ? '签发中…' : `签发${target.buttonLabel}` }}
          </button>
        </div>
      </article>
    </div>
    <p role="status" class="si-message" :class="{ error: !lastOk }" data-testid="issue-message">{{ message }}</p>
    <details v-if="recentAttempts.length" class="si-attempts" data-testid="issue-attempts">
      <summary>最近签发尝试（含被闸门挡住的尝试）</summary>
      <ul>
        <li v-for="attempt in recentAttempts" :key="attempt.id" :data-testid="`attempt-${attempt.id}`" :class="{ failed: !attempt.ok }">
          {{ formatTime(attempt.at) }} · {{ segmentName(attempt.segment) }} · {{ attempt.ok ? '已签发' : '未签发' }}：{{ attempt.message }}
        </li>
      </ul>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { issueGate, segmentReadiness, type IssueGate, type ReportFlow, type SegmentId } from '@/domain/review-flow'
import { approveReportSegment, issueSegmentCopy, loadReportFlow } from '@/review/actions'

type TargetKey = SegmentId | 'all'
const props = defineProps<{ report: string }>()
const emit = defineEmits<{ changed: [] }>()

const flow = ref<ReportFlow>(loadReportFlow(props.report))
const message = ref('')
const lastOk = ref(true)
const busy = ref<TargetKey | ''>('')

const targets: { key: TargetKey; label: string; buttonLabel: string }[] = [
  { key: 'east', label: '东段副本', buttonLabel: '东段公开副本' },
  { key: 'west', label: '西段副本', buttonLabel: '西段公开副本' },
  { key: 'all', label: '全件副本', buttonLabel: '全件公开副本' },
]

const gates = computed<Record<TargetKey, IssueGate>>(() => ({
  east: issueGate(flow.value, 'east'),
  west: issueGate(flow.value, 'west'),
  all: issueGate(flow.value, 'all'),
}))
const recentAttempts = computed(() => [...flow.value.attempts].slice(-6).reverse())

watch(() => props.report, (value) => {
  flow.value = loadReportFlow(value)
  message.value = ''
})

function gateOf(key: TargetKey): IssueGate {
  return gates.value[key]
}

function segmentState(key: SegmentId): string {
  const round = gates.value[key].round ?? flow.value.rounds.at(-1)
  if (!round) return 'none'
  return segmentReadiness(flow.value, round, key).state
}

function statusText(key: TargetKey): string {
  const gate = gates.value[key]
  if (gate.allowed && gate.approval) {
    return `可签发：依据第 ${gate.round?.no ?? '?'} 轮核准回执 ${gate.approval.no}。`
  }
  if (key === 'all') return '全件未完成东西两段本轮核准。'
  const round = gate.round ?? flow.value.rounds.at(-1)
  if (!round) return '尚无审读轮次。'
  const readiness = segmentReadiness(flow.value, round, key)
  if (readiness.state === 'received') return `${key === 'east' ? '东段' : '西段'}已有本轮实收回执，但尚未核准。`
  if (readiness.state === 'approved') return `${key === 'east' ? '东段' : '西段'}已核准。`
  return `${key === 'east' ? '东段' : '西段'}本轮未齐证（实收与签收依据不足）。`
}

function segmentName(segment: TargetKey) {
  if (segment === 'all') return '全件'
  return segment === 'east' ? '东段' : '西段'
}

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}

function approveSegment(key: SegmentId) {
  const result = approveReportSegment(props.report, key)
  lastOk.value = result.ok
  message.value = result.message
  flow.value = loadReportFlow(props.report)
}

function issue(key: TargetKey) {
  busy.value = key
  const result = issueSegmentCopy(props.report, key)
  lastOk.value = result.ok
  message.value = result.message
  busy.value = ''
  flow.value = loadReportFlow(props.report)
  if (result.ok) emit('changed')
}

defineExpose({ refresh: () => { flow.value = loadReportFlow(props.report) } })
</script>

<style scoped>
.segment-issue { border: 1px solid var(--border); border-radius: 12px; background: #fff; padding: 16px; margin: 14px 0; display: grid; gap: 10px; }
.segment-issue h3 { margin: 0; font-size: 17px; }
.si-desc { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.6; }
.si-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
.si-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px; background: #fafcf9; display: grid; gap: 6px; align-content: start; }
.si-card.ready { border-color: #708c70; box-shadow: inset 0 0 0 1px #708c70; }
.si-card h4 { margin: 0; font-size: 15px; }
.si-status { margin: 0; font-size: 12px; color: #344e40; line-height: 1.5; }
.si-blockers { margin: 0; padding-left: 16px; font-size: 12px; color: #8a5a00; display: grid; gap: 2px; }
.si-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.si-message { margin: 0; font-size: 13px; min-height: 1.2em; }
.si-message.error { color: #b42318; }
.si-attempts summary { cursor: pointer; font-size: 13px; font-weight: 600; }
.si-attempts ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: var(--muted); display: grid; gap: 3px; }
.si-attempts li.failed { color: #b42318; }
</style>
