<template>
  <section class="page intake">
    <header class="page-head">
      <div><h2>报告来件登记</h2><p class="page-desc">查验来件后，将证据补入原报告的复核队列。</p></div>
      <RouterLink to="/dossier">打开报告证据包</RouterLink>
    </header>
    <form @submit.prevent="validate">
      <label>来件 JSON <textarea v-model="input" rows="8" cols="60" @input="staged = null" /></label>
      <button type="button" class="btn" @click="example">填入来件示例</button>
      <button type="button" class="btn" @click="roundExample">填入东段轮次补件示例</button>
      <button type="submit" class="btn primary">检查来件</button>
    </form>
    <p role="status">{{ status }}</p>
    <section v-if="staged" aria-label="来件预览">
      <h3>{{ staged.carrier }} · {{ staged.report }}</h3>
      <article v-for="(item, index) in staged.items" :key="index">
        <h4>{{ evidenceKinds[item.kind].label }} · 来源 {{ item.source }} · {{ item.audience === 'public' ? '拟公开' : '内部复核' }}<span v-if="item.segment" class="intake-seg"> · 本轮{{ item.segment === 'east' ? '东段' : '西段' }}实收</span></h4>
        <DossierContent :body="item.body" audience="review" />
      </article>
      <button type="button" class="btn primary" @click="register">登记本批来件</button>
    </section>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { readIntake, type Intake } from '@/dossier/intake'
import { addEvidence, evidenceKinds, readDossier, saveDossier } from '@/dossier/records'
import { registerRoundIntakeBatch } from '@/review/actions'

const input = ref('')
const staged = ref<Intake | null>(null)
const status = ref('')

function example() {
  input.value = JSON.stringify({ report: 'REPO-0001', carrier: 'IN-0912', items: [
    { kind: 'indicator', source: 901, audience: 'public', body: '<p>复测备用率 <strong>76%</strong>。</p>' },
    { kind: 'review', source: 901, audience: 'review', body: '<p>复核员补记 <em>需复测</em>。</p>' },
  ] }, null, 2)
  staged.value = null
  status.value = ''
}

function roundExample() {
  input.value = JSON.stringify({ report: 'REPO-0001', carrier: 'IN-EAST-R2', items: [
    { kind: 'measure', source: 901, segment: 'east', audience: 'public', body: '<p>东段措施补件核实：<strong>移动供电车已到位并恢复供电</strong>，备用率 76%，只证明东段恢复。</p>' },
  ] }, null, 2)
  staged.value = null
  status.value = ''
}

function validate() {
  staged.value = null
  try {
    const intake = readIntake(input.value)
    if (!listRows('report').some(row => row['报告编号'] === intake.report)) throw new Error('没有这份报告。')
    staged.value = intake
    status.value = `已检查 ${intake.items.length} 条来件。`
  } catch (error) {
    status.value = error instanceof Error ? error.message : '来件无法检查。'
  }
}

function sourceRow(intake: Intake, item: Intake['items'][number]) {
  return listRows(item.kind).find(row => Number(row.id) === item.source && row['报告编号'] === intake.report)
}

function register() {
  const intake = staged.value
  if (!intake) return
  try {
    for (const item of intake.items) {
      if (!sourceRow(intake, item)) throw new Error(`报告 ${intake.report} 缺少来源 ${item.source}。`)
    }
    let dossier = readDossier(intake.report)
    const legacyItems = intake.items.filter(item => !item.segment)
    const roundItems = intake.items.filter((item): item is Intake['items'][number] & { segment: 'east' | 'west' } => Boolean(item.segment))
    for (const item of legacyItems) {
      const source = sourceRow(intake, item)!
      dossier = addEvidence(dossier, item.kind, source, item.body, item.audience)
    }
    if (legacyItems.length) saveDossier(intake.report, dossier)
    if (roundItems.length) {
      const result = registerRoundIntakeBatch(intake.report, {
        carrier: intake.carrier,
        operator: '来件登记',
        items: roundItems.map(item => {
          const source = sourceRow(intake, item)!
          return {
            segment: item.segment,
            evidenceKind: item.kind,
            sourceId: item.source,
            itemTitle: String(source[evidenceKinds[item.kind].title] || `记录 ${item.source}`),
            quoteHtml: item.body,
            audience: item.audience,
          }
        }),
      })
      if (!result.ok) {
        status.value = result.message
        return
      }
    }
    staged.value = null
    status.value = `${intake.carrier} 的 ${intake.items.length} 条证据已登记${roundItems.length ? `，其中 ${roundItems.length} 条已按本轮区段实收并出具回执` : '进入复核'}。`
  } catch (error) {
    status.value = error instanceof Error ? error.message : '来件登记失败。'
  }
}
</script>

<style scoped>
.intake { display: grid; gap: .8rem; }
.intake label { display: flex; gap: .5rem; align-items: start; margin: .5rem 0; }
.intake textarea { width: min(42rem, 70vw); }
.intake .btn { margin-right: .5rem; }
.intake-seg { color: #1f6feb; font-size: .9em; }
</style>
