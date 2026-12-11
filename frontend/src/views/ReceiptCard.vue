<template>
  <article class="receipt-card" :data-testid="`receipt-${receipt.no}`">
    <header class="receipt-head">
      <strong class="receipt-title">{{ titlePrefix ? `${titlePrefix}回执 · ` : '' }}{{ receipt.title }}</strong>
      <span class="receipt-no">{{ receipt.no }}</span>
      <span v-if="receipt.operator" class="receipt-operator">{{ receipt.operator }}</span>
      <span class="ri-time">{{ formatTime(receipt.at) }}</span>
    </header>
    <div v-if="$slots.meta || extra" class="receipt-meta">
      <slot name="meta"><span>{{ extra }}</span></slot>
    </div>
    <DossierContent v-if="receipt.quoteHtml" :body="receipt.quoteHtml" audience="review" />
    <p v-if="receipt.note" class="receipt-note">普通附注：{{ receipt.note }}</p>
  </article>
</template>

<script setup lang="ts">
import DossierContent from './DossierContent.vue'
import type { Receipt } from '@/domain/review-flow'

defineProps<{
  receipt: Receipt
  titlePrefix?: string
  extra?: string
}>()

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}
</script>

<style scoped>
.receipt-card { border: 1px solid var(--border); border-radius: 8px; padding: 9px 12px; background: #fff; display: grid; gap: 5px; }
.receipt-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; font-size: 13px; }
.receipt-title { font-size: 13.5px; }
.receipt-no { font-family: 'IBM Plex Mono', monospace; font-size: 12px; color: #1f6feb; }
.receipt-operator { font-size: 12px; color: #344e40; }
.ri-time { margin-left: auto; font-size: 12px; color: var(--muted); }
.receipt-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; color: #344e40; }
.receipt-note { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
</style>
