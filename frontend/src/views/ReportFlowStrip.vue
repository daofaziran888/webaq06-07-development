<template>
  <section class="report-flow-strip" data-testid="report-flow-strip">
    <header class="rfs-head">
      <h3>报告送审轮次与待办回写</h3>
      <RouterLink class="btn" :to="`/report-flow?report=${encodeURIComponent(selected)}`" data-testid="open-report-flow-console">
        打开报告送审流转台
      </RouterLink>
    </header>
    <div class="rfs-grid">
      <article
        v-for="item in cards"
        :key="item.report"
        class="rfs-card"
        :data-testid="`strip-card-${item.report}`"
      >
        <RouterLink class="rfs-report" :to="`/report-flow?report=${encodeURIComponent(item.report)}`">{{ item.report }}</RouterLink>
        <span class="rfs-status" :data-report-status="item.rowStatus">{{ item.rowStatus || '未送审' }}</span>
        <p class="rfs-round">{{ item.roundText }}</p>
        <p class="rfs-segments">
          <span class="seg-badge east" :class="item.eastState">{{ segmentText(item.eastState) }}东段</span>
          <span class="seg-badge west" :class="item.westState">{{ segmentText(item.westState) }}西段</span>
        </p>
        <ul v-if="item.todos.length" class="rfs-todos" data-testid="strip-todos">
          <li v-for="todo in item.todos" :key="todo.id">
            <RouterLink :to="todo.destination" :data-testid="`strip-todo-${todo.id}`">{{ todo.title }}</RouterLink>
          </li>
        </ul>
        <p v-else class="rfs-no-todo">无未结待办</p>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { listRows } from '@/data/local-store'
import { activeRound, segmentReadiness, type SegmentState } from '@/domain/review-flow'
import { getAllFlows, subscribeFlow } from '@/review/store'

const selected = ref(String(listRows('report')[0]?.['报告编号'] ?? 'REPO-0001'))
const tick = ref(0)
const unsubscribe = subscribeFlow(() => { tick.value += 1 })
onMounted(() => { tick.value += 1 })
onBeforeUnmount(unsubscribe)

const cards = computed(() => {
  void tick.value
  const flows = getAllFlows()
  return listRows('report').map((row) => {
    const report = String(row['报告编号'] ?? '')
    const flow = flows[report]
    const current = flow ? activeRound(flow) : undefined
    const roundForReadiness = current ?? flow?.rounds.at(-1)
    const east = flow && roundForReadiness ? segmentReadiness(flow, roundForReadiness, 'east') : null
    const west = flow && roundForReadiness ? segmentReadiness(flow, roundForReadiness, 'west') : null
    return {
      report,
      rowStatus: String(row.status ?? ''),
      roundText: flow?.rounds.length
        ? `共 ${flow.rounds.length} 轮 · ${current ? `第 ${current.no} 轮审读中` : `末轮：${flow.rounds.at(-1)?.state === 'withdrawn' ? '已撤回' : '已核准'}`}`
        : '尚未送交审读',
      eastState: (east?.state ?? 'none') as SegmentState,
      westState: (west?.state ?? 'none') as SegmentState,
      todos: (flow?.todos ?? []).filter(todo => todo.status === 'open'),
    }
  })
})

function segmentText(state: SegmentState) {
  return ({ none: '未受理', received: '已实收', approved: '已核准' } as Record<SegmentState, string>)[state]
}
</script>

<style scoped>
.report-flow-strip { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; margin: 0 0 14px; }
.rfs-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.rfs-head h3 { margin: 0; font-size: 16px; }
.rfs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-top: 10px; }
.rfs-card { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; display: grid; gap: 6px; align-content: start; background: #fbfdfb; }
.rfs-report { font-weight: 700; color: #175849; text-decoration: none; font-size: 14px; }
.rfs-status { font-size: 12px; color: #344e40; }
.rfs-round { margin: 0; font-size: 12px; color: var(--muted); }
.rfs-segments { display: flex; gap: 6px; margin: 0; flex-wrap: wrap; }
.seg-badge { display: inline-block; border-radius: 999px; padding: 1px 10px; font-size: 12px; font-weight: 700; color: #fff; opacity: .55; }
.seg-badge.east { background: #1f6feb; }
.seg-badge.west { background: #9a6700; }
.seg-badge.approved { opacity: 1; box-shadow: 0 0 0 2px #dce9cc; }
.seg-badge.received { opacity: .85; }
.rfs-todos { margin: 0; padding-left: 16px; display: grid; gap: 3px; }
.rfs-todos a { font-size: 12.5px; color: #b42318; }
.rfs-no-todo { margin: 0; font-size: 12px; color: var(--muted); }
</style>
