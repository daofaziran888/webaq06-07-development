<template>
  <section class="flow-card correction-card" data-testid="correction-card" :data-report="report">
    <h3>收到更正：撤回首轮指标签收</h3>
    <p class="flow-hint">
      登记后按证据包实际出具情况自动分流：对应区段副本已签发 → 从该副本追办更正（原副本原样可查）；
      该区段仅实收未签发 → 回到本轮补签待办，实收回执仍可续查，不追办未签发副本。
    </p>
    <div class="correction-form">
      <label>更正编号
        <input v-model="carrier" data-testid="correction-carrier" placeholder="如 CORR-EAST-SIGN-01" />
      </label>
      <label>更正区段
        <select v-model="segment" data-testid="correction-segment">
          <option value="east">东段（撤回首轮东段指标签收）</option>
          <option value="west">西段（撤回首轮西段指标签收）</option>
        </select>
      </label>
      <label class="correction-note-field">更正说明（普通字句）
        <input v-model="note" data-testid="correction-note" placeholder="如：首轮审读员撤回东段指标签收" />
      </label>
      <button class="btn primary" type="button" data-testid="btn-correction-submit" @click="submit">
        登记{{ segment === 'east' ? '东段' : '西段' }}签收更正
      </button>
    </div>
    <p role="status" class="correction-message" :class="{ error: !lastOk }" data-testid="correction-message">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { SegmentId } from '@/domain/review-flow'
import { receiveSignoffCorrection } from '@/review/actions'

const props = defineProps<{ report: string }>()
const emit = defineEmits<{ changed: [branch?: string] }>()

const carrier = ref('CORR-EAST-SIGN-01')
const segment = ref<SegmentId>('east')
const note = ref('首轮审读员撤回东段指标签收')
const message = ref('')
const lastOk = ref(true)

watch(() => props.report, () => {
  message.value = ''
})

function submit() {
  const result = receiveSignoffCorrection(props.report, {
    carrier: carrier.value,
    segment: segment.value,
    note: note.value || undefined,
  })
  lastOk.value = result.ok
  message.value = result.message
  if (result.ok) emit('changed', result.branch)
}
</script>

<style scoped>
.correction-card { background: #fff; border: 1px solid #e7c9c5; border-radius: 12px; padding: 16px 18px; display: grid; gap: 10px; }
.correction-card h3 { margin: 0; font-size: 17px; }
.flow-hint { margin: 0; font-size: 12.5px; color: var(--muted); line-height: 1.7; }
.correction-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 14px; align-items: end; }
.correction-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.correction-form input, .correction-form select { font: inherit; padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; }
.correction-note-field { grid-column: span 2; }
.correction-form .btn { justify-self: start; }
.correction-message { margin: 0; font-size: 13px; min-height: 1.4em; }
.correction-message.error { color: #b42318; }
@media (max-width: 720px) {
  .correction-note-field { grid-column: auto; }
}
</style>
