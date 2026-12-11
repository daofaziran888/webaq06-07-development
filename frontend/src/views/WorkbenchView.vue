<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <RouterLink v-if="meta.key === 'report'" class="btn" to="/report-flow" data-testid="report-flow-console-link">
          报告送审流转台
        </RouterLink>
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <ReportFlowStrip v-if="meta.key === 'report'" />

    <!-- 跨模块交互面板 -->
    <details class="cross-module-panel" data-testid="cross-module-panel" :open="crossPanelOpen">
      <summary class="cross-panel-summary" @click.prevent="crossPanelOpen = !crossPanelOpen">
        <span>跨模块数据流面板</span>
        <span class="cross-panel-badge">{{ crossModuleInfo.relatedCount }} 个关联模块</span>
      </summary>
      <div class="cross-panel-body" v-if="crossPanelOpen">
        <!-- 关联模块列表 -->
        <div class="cross-section">
          <h4>关联模块 ({{ crossModuleInfo.relatedCount }})</h4>
          <div class="cross-tags">
            <router-link
              v-for="rel in crossModuleInfo.relatedModules"
              :key="rel.key"
              :to="`/workbench/${rel.key}`"
              class="cross-tag"
              :data-testid="`cross-link-${rel.key}`"
            >
              {{ rel.label }}
              <span class="cross-relation">({{ rel.relation }})</span>
            </router-link>
            <span v-if="!crossModuleInfo.relatedModules.length" class="cross-empty">暂无关联模块</span>
          </div>
        </div>
        <!-- 数据流描述 -->
        <div class="cross-section" v-if="crossModuleInfo.descriptions.length">
          <h4>数据流描述</h4>
          <ul class="cross-descriptions">
            <li v-for="(desc, idx) in crossModuleInfo.descriptions" :key="idx">{{ desc }}</li>
          </ul>
        </div>
        <!-- 构建逆向验证 -->
        <div class="cross-section">
          <h4>构建逆向验证</h4>
          <div class="verify-checks">
            <div
              v-for="check in crossModuleInfo.verificationChecks"
              :key="check.name"
              class="verify-check"
              :class="{ passed: check.passed, failed: !check.passed }"
              :data-testid="`verify-${check.name}`"
            >
              <span class="verify-icon">{{ check.passed ? '✓' : '✗' }}</span>
              <span class="verify-name">{{ check.name }}</span>
              <span class="verify-detail">{{ check.detail }}</span>
            </div>
          </div>
        </div>
        <!-- 安全校验 -->
        <div class="cross-section" v-if="crossModuleInfo.key === 'source'">
          <h4>数据来源合规校验</h4>
          <div class="compliance-info">
            <p>来源完整性: {{ crossModuleInfo.sourceIntegrity.valid ? '通过' : '异常' }}</p>
            <p v-if="crossModuleInfo.sourceIntegrity.invalidSources.length">
              不合规来源: {{ crossModuleInfo.sourceIntegrity.invalidSources.join('; ') }}
            </p>
          </div>
        </div>
        <div class="cross-section" v-if="crossModuleInfo.key === 'threshold'">
          <h4>合规规则过滤</h4>
          <div class="compliance-info">
            <p>合规状态: {{ crossModuleInfo.complianceFilter.passed ? '通过' : '存在违规' }}</p>
            <ul v-if="crossModuleInfo.complianceFilter.violatedRules.length">
              <li v-for="(rule, idx) in crossModuleInfo.complianceFilter.violatedRules" :key="idx">{{ rule }}</li>
            </ul>
          </div>
        </div>
      </div>
    </details>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { allRows } from '@/data/local-store'
import {
  getRelatedModules,
  getModuleDependencyLabel,
  reverseVerifyModule,
  validateSourceIntegrity,
  applyComplianceFilter,
  CROSS_MODULE_LINKS,
} from '@/domain/cross-module'
import type { EntryRow } from '@/data/types'
import ReportFlowStrip from './ReportFlowStrip.vue'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已核准') ? '已核准' : meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

// 跨模块交互面板状态
const crossPanelOpen = ref(true)
const crossModuleInfo = computed(() => {
  const relatedKeys = getRelatedModules(meta.key)
  const relatedModules = relatedKeys.map(key => {
    const link = CROSS_MODULE_LINKS.find(
      l => (l.from === meta.key && l.to === key) || (l.from === key && l.to === meta.key),
    )
    return {
      key,
      label: getModuleDependencyLabel(key),
      relation: link?.relation ?? 'N:N',
    }
  })
  const relatedCount = relatedKeys.length

  const descriptions = CROSS_MODULE_LINKS
    .filter(l => l.from === meta.key || l.to === meta.key)
    .map(l => `${getModuleDependencyLabel(l.from)} → ${getModuleDependencyLabel(l.to)}: ${l.description}`)

  // 构建逆向验证
  const currentRows = allRows()[meta.key] ?? []
  const verifyResult = reverseVerifyModule(meta.key, currentRows, meta.entity)
  const verificationChecks = verifyResult.checks

  // 安全校验数据
  const currentAllRows = allRows()
  const sourceIntegrity = meta.key === 'source'
    ? validateSourceIntegrity(currentAllRows['source'] ?? [])
    : { valid: true, invalidSources: [] as string[], warning: '' }

  const complianceFilter = meta.key === 'threshold'
    ? applyComplianceFilter(
        currentAllRows['indicator'] ?? [],
        currentAllRows['threshold'] ?? [],
        currentAllRows['regulation'] ?? [],
      )
    : { passed: true, violatedRules: [] as string[], affectedThresholds: [] as string[], correctedValues: {} as Record<string, string> }

  return {
    key: meta.key,
    relatedCount,
    relatedModules,
    descriptions,
    verificationChecks,
    sourceIntegrity,
    complianceFilter,
  }
})

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
