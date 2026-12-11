<template>
  <section class="page dossier" data-testid="report-dossier-page">
    <header class="page-head">
      <div>
        <h2>报告证据包</h2>
        <p class="page-desc">按轮次实收补件、按区段核准签发公开副本；更正沿实际出具的副本追办，原副本原样可查。</p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/report-flow">报告送审流转台</RouterLink>
        <RouterLink class="btn" to="/dossier/intake">报告来件登记</RouterLink>
      </div>
    </header>
    <label class="filter-item">报告编号
      <select v-model="report" data-testid="dossier-report-select" @change="onReportChange">
        <option v-for="row in reports" :key="row.id" :value="String(row['报告编号'])">{{ row['报告编号'] }} · {{ row['报告标题'] }}</option>
      </select>
    </label>

    <RoundIntakePanel :key="`intake-${report}`" :report="report" @changed="reloadDossier" />
    <SegmentIssuePanel ref="issuePanelRef" :report="report" @changed="reloadDossier" />
    <CorrectionPanel :report="report" @changed="reloadDossier" />

    <details class="legacy-panel" data-testid="legacy-evidence-panel">
      <summary>手工选取业务记录加入复核材料（旧证据通道）</summary>
      <form v-if="report" class="evidence-form" @submit.prevent="addSection">
        <h3>选取业务记录</h3>
        <label>证据类型 <select v-model="kind"><option v-for="(item, name) in evidenceKinds" :key="name" :value="name">{{ item.label }}</option></select></label>
        <label>来源条目 <select v-model="source" required>
          <option value="">选择同报告条目</option>
          <option v-for="row in availableRows" :key="row.id" :value="String(row.id)">{{ row[evidenceKinds[kind].title] }} · {{ row[evidenceKinds[kind].detail] }}</option>
        </select></label>
        <label>使用范围 <select v-model="audience"><option value="review">内部复核</option><option value="public">公开副本</option></select></label>
        <label>证据说明 <textarea v-model="body" placeholder="支持段落和重点标记" required></textarea></label>
        <button class="btn primary" type="submit">加入复核材料</button>
      </form>
    </details>

    <p role="status">{{ message }}</p>

    <section aria-label="复核材料" data-testid="dossier-materials">
      <h3>复核材料</h3>
      <p v-if="!dossier.sectionList.length">本报告还没有复核材料。可在上方按轮次实收补件，或用旧通道选取业务记录。</p>
      <article v-for="item in dossier.sectionList" :key="item.id" class="evidence-card" :data-testid="`material-${item.id}`">
        <h4>
          {{ evidenceKinds[item.kind].label }} · {{ item.title }}
          <span v-if="item.roundNo" class="round-tag" :data-testid="`material-round-tag-${item.id}`">
            第{{ item.roundNo }}轮{{ item.segment === 'east' ? '·东段' : item.segment === 'west' ? '·西段' : '' }}实收
          </span>
        </h4>
        <p>{{ item.audience === 'public' ? '公开副本' : '内部复核' }} · {{ decisions[item.decision] }}</p>
        <DossierContent :body="item.body" audience="review" />
        <template v-if="!item.roundNo">
          <button class="btn" type="button" @click="decide(item.id, 'accepted')">确认材料</button>
          <button class="btn" type="button" @click="decide(item.id, 'returned')">退回材料</button>
        </template>
        <p v-else class="round-material-hint">轮次实收材料的核准以报告送审流转台的本轮区段核准为准。</p>
      </article>
    </section>

    <section aria-label="公开预览" data-testid="dossier-public-preview">
      <h3>旧通道公开预览（已确认且拟公开的材料）</h3>
      <p v-if="!publicSections.length">暂无可经旧通道签发的公开证据；区段副本请使用上方「区段公开副本签发」。</p>
      <article v-for="item in publicSections" :key="item.id" class="evidence-card">
        <h4>{{ item.title }}</h4>
        <DossierContent :body="item.body" audience="public" />
      </article>
      <button class="btn primary" type="button" data-testid="issue-legacy" :disabled="!publicSections.length" @click="issueLegacy">
        签发通用公开副本（旧通道）
      </button>
    </section>

    <section aria-label="签发记录" data-testid="dossier-editions">
      <h3>签发记录</h3>
      <p v-if="!dossier.editions.length">本报告尚未签发任何副本。</p>
      <article
        v-for="edition in dossier.editions"
        :key="edition.number"
        class="evidence-card edition-card"
        :class="{ highlighted: highlightNumber === edition.number }"
        :data-testid="`edition-${edition.number}`"
        :data-edition-number="edition.number"
      >
        <h4>
          第 {{ edition.number }} 版
          <span class="edition-seg" :class="edition.segment ?? 'legacy'">{{ editionSegmentLabel(edition.segment) }}</span>
          · {{ edition.state === 'issued' ? '已签发' : '已归档' }}
        </h4>
        <p>含 {{ edition.sections.length }} 条证据<template v-if="edition.issuedAt"> · {{ formatTime(edition.issuedAt) }}</template></p>
        <p v-if="edition.basis" class="edition-basis" :data-testid="`edition-basis-${edition.number}`">
          核准依据：第 {{ edition.basis.roundNo }} 轮核准回执 {{ edition.basis.approvalId }}；
          签收单 {{ edition.basis.signOffIds.length }} 份 · 实收回执 {{ edition.basis.intakeIds.length }} 条
        </p>
        <p v-if="edition.correctionIds?.length" class="edition-correction" data-testid="edition-correction-banner">
          <strong>签收更正追办中：</strong>
          更正 {{ correctionLabels(edition).join('、') }} 已从本副本追办；本版副本按签发时内容原样留存，仍可下载查证，不被更正改写。
        </p>
        <div class="edition-actions">
          <button class="btn" type="button" :data-testid="`download-edition-${edition.number}`" @click="download(edition)">下载公开副本</button>
          <button v-if="edition.state === 'issued'" class="btn" type="button" @click="archive(edition.number)">归档此版本</button>
        </div>
      </article>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import RoundIntakePanel from './RoundIntakePanel.vue'
import SegmentIssuePanel from './SegmentIssuePanel.vue'
import CorrectionPanel from './CorrectionPanel.vue'
import { publicEditionDocument } from '@/dossier/edition'
import { addEvidence, archiveEdition, eligibleSections, evidenceKinds, issueEdition, readDossier, saveDossier } from '@/dossier/records'
import type { Edition, EvidenceKind, Section } from '@/dossier/records'
import { loadReportFlow } from '@/review/actions'

const route = useRoute()
const reports = listRows('report')
const routeReport = String(route.query.report ?? '')
const report = ref(routeReport && reports.some(row => String(row['报告编号']) === routeReport)
  ? routeReport
  : String(reports[0]?.['报告编号'] ?? ''))
const highlightNumber = ref(Number(route.query.edition ?? 0) || 0)
const kind = ref<EvidenceKind>('indicator')
const source = ref('')
const body = ref('')
const audience = ref<Section['audience']>('review')
const dossier = ref(readDossier(report.value))
const message = ref('')
const issuePanelRef = ref<InstanceType<typeof SegmentIssuePanel> | null>(null)
const decisions = { pending: '待复核', accepted: '已确认', returned: '已退回' }
const availableRows = computed(() => listRows(kind.value).filter(row => String(row['报告编号'] ?? '') === report.value))
const publicSections = computed(() => eligibleSections(dossier.value))

function reloadDossier() {
  dossier.value = readDossier(report.value)
  issuePanelRef.value?.refresh()
  if (highlightNumber.value) {
    void nextTick(() => {
      document.querySelector(`[data-edition-number="${highlightNumber.value}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }
}

function onReportChange() {
  dossier.value = readDossier(report.value)
  source.value = ''
  body.value = ''
  message.value = ''
  highlightNumber.value = 0
  issuePanelRef.value?.refresh()
}

function persist(next: typeof dossier.value, status: string) {
  saveDossier(report.value, next)
  dossier.value = next
  message.value = status
}

function addSection() {
  const row = availableRows.value.find(item => String(item.id) === source.value)
  if (!row) return
  try {
    persist(addEvidence(dossier.value, kind.value, row, body.value, audience.value), '材料已加入复核。')
    body.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料未保存。'
  }
}

function decide(id: string, decision: Section['decision']) {
  const sectionList = dossier.value.sectionList.map(section => section.id === id ? { ...section, decision } : section)
  persist({ ...dossier.value, sectionList }, decisions[decision])
}

function issueLegacy() {
  try {
    const next = issueEdition(dossier.value)
    persist(next, `通用公开副本第 ${next.sequence} 版已签发。`)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '签发失败。'
  }
}

function archive(number: number) {
  persist(archiveEdition(dossier.value, number), `第 ${number} 版已归档。`)
}

function editionSegmentLabel(segment?: Edition['segment']) {
  if (segment === 'east') return '东段副本'
  if (segment === 'west') return '西段副本'
  if (segment === 'all') return '全件副本'
  return '通用副本'
}

/** 把副本上挂接的更正内部 id 翻译成可追溯的更正编号/来件号。 */
function correctionLabels(edition: Edition): string[] {
  const flow = loadReportFlow(report.value)
  return (edition.correctionIds ?? []).map((id) => {
    const correction = flow.corrections.find(item => item.id === id)
    return correction ? `${correction.no}（${correction.carrier}）` : id
  })
}

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}

function download(edition: Edition) {
  const blob = new Blob([publicEditionDocument(report.value, edition)], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `公开证据包-${edition.segment === 'east' ? '东段' : edition.segment === 'west' ? '西段' : edition.segment === 'all' ? '全件' : '通用'}-第${edition.number}版.html`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>

<style scoped>
.dossier { display: grid; gap: 1rem; }
.evidence-form { display: grid; gap: .6rem; justify-items: start; margin-top: .6rem; }
.evidence-form label { display: flex; gap: .6rem; align-items: start; }
.evidence-form textarea { width: min(38rem, 65vw); min-height: 5rem; }
.evidence-card { border: 1px solid #c3c8d2; padding: .8rem; margin: .5rem 0; }
.evidence-card .btn { margin-right: .4rem; }
.legacy-panel { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; }
.legacy-panel summary { cursor: pointer; font-weight: 600; font-size: 14px; }
.round-tag { display: inline-block; margin-left: 8px; border-radius: 999px; background: #e6ede7; color: #163e32; font-size: 12px; padding: 1px 10px; vertical-align: middle; }
.round-material-hint { font-size: 12px; color: var(--muted); margin: 4px 0 0; }
.edition-card.highlighted { border-color: #b42318; box-shadow: 0 0 0 2px rgb(180 35 24 / 25%); }
.edition-seg { display: inline-block; border-radius: 999px; padding: 1px 10px; font-size: 12px; color: #fff; vertical-align: middle; }
.edition-seg.east { background: #1f6feb; }
.edition-seg.west { background: #9a6700; }
.edition-seg.all { background: #16794c; }
.edition-seg.legacy { background: #64748b; }
.edition-basis { font-size: 12px; color: #344e40; margin: 4px 0; }
.edition-correction { font-size: 12.5px; color: #b42318; background: #fdf3f2; border: 1px solid #e7c9c5; border-radius: 8px; padding: 8px 10px; margin: 6px 0; }
.edition-actions { display: flex; gap: .4rem; flex-wrap: wrap; }
</style>
