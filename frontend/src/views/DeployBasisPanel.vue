<template>
  <section class="deploy-basis-panel" data-testid="deploy-basis-panel" aria-label="部署依据核对">
    <div class="basis-head">
      <h3>部署依据核对</h3>
      <p>核对某次构建时，从<b>已经确认的生产配置</b>中挑选依据，并对照同批已经登记的构建产物。冲突后的可用性以这里的最新事实为准。</p>
    </div>

    <div class="basis-picker" data-testid="deploy-basis-picker" role="group" aria-label="选择生产配置依据">
      <button
        v-for="config in choices"
        :key="String(config.id)"
        type="button"
        class="basis-option"
        :class="{ active: selected?.id === config.id }"
        :data-testid="`deploy-basis-config-${config.id}`"
        :data-status="String(config.status)"
        :data-available="configAvailability(config) === 'available' ? 'true' : 'false'"
        :aria-pressed="selected?.id === config.id"
        @click="selectedId = Number(config.id)"
      >
        <span class="basis-option-top">
          <span class="basis-key">{{ config['配置键'] }}</span>
          <span class="basis-tag" :class="availabilityClass(config)">{{ config.status }}</span>
        </span>
        <span class="basis-value">{{ config['配置值'] }}</span>
        <span class="basis-meta">{{ config['生效环境'] }} · {{ config['稿件标识'] }}</span>
      </button>
      <p v-if="!choices.length" class="empty-inline">暂无生产/全环境构建配置，先在「构建配置」中登记并确认。</p>
    </div>

    <div v-if="selected" class="basis-detail" data-testid="deploy-basis-detail">
      <div class="basis-detail-head">
        <span class="basis-detail-title">
          依据：{{ selected['配置键'] }} = {{ selected['配置值'] }}
        </span>
        <span
          class="basis-availability"
          :class="availabilityClass(selected)"
          data-testid="deploy-basis-availability"
          :data-available="configAvailability(selected) === 'available' ? 'true' : 'false'"
        >
          {{ availabilityText(selected) }}
        </span>
      </div>
      <p class="basis-detail-meta">
        生效环境：{{ selected['生效环境'] }} ｜ 稿件标识：{{ selected['稿件标识'] }} ｜ 经手编辑：{{ selected['经手编辑'] }}
      </p>
      <p v-if="configAvailability(selected) === 'withdrawn'" class="basis-warning" data-testid="deploy-basis-withdrawn-warning">
        该配置已撤回并生效，不是部署验证中实际可用的依据；晚到的确认提交不会恢复它。
      </p>

      <h4 class="batch-title">同批已经登记的产物（{{ batchArtifacts.length }}）</h4>
      <ul class="batch-artifact-list" data-testid="deploy-basis-artifacts">
        <li
          v-for="artifact in batchArtifacts"
          :key="String(artifact.id)"
          class="batch-artifact"
          :class="{ linked: linkedIds.has(Number(artifact.id)) }"
          :data-testid="`deploy-basis-artifact-${artifact.id}`"
          :data-linked="linkedIds.has(Number(artifact.id)) ? 'true' : 'false'"
          :data-status="String(artifact.status)"
        >
          <span class="artifact-path">{{ artifact['产物路径'] }}</span>
          <span class="artifact-meta">{{ artifact['编译版本'] }} · {{ artifact['稿件标识'] }} · {{ artifact.status }}</span>
          <span v-if="linkedIds.has(Number(artifact.id))" class="linked-tag" data-testid="deploy-basis-link-tag">
            已关联到该配置依据
          </span>
        </li>
        <li v-if="!batchArtifacts.length" class="empty-inline">暂无同批产物登记记录。</li>
      </ul>
    </div>

    <div class="availability-board">
      <div class="availability-col">
        <h4>部署验证中实际可用的生产配置</h4>
        <ul class="config-list" data-testid="deploy-available-configs">
          <li
            v-for="config in available"
            :key="`avail-${String(config.id)}`"
            class="config-item available"
            :data-testid="`deploy-available-config-${config.id}`"
          >
            <span>{{ config['配置键'] }}</span>
            <span class="config-value">{{ config['配置值'] }}</span>
            <span class="basis-tag ok">{{ config.status }}</span>
          </li>
          <li v-if="!available.length" class="empty-inline">当前没有已确认的生产配置。</li>
        </ul>
      </div>
      <div class="availability-col">
        <h4>不可用（待确认 / 已撤回）</h4>
        <ul class="config-list" data-testid="deploy-unavailable-configs">
          <li
            v-for="config in unavailable"
            :key="`unavail-${String(config.id)}`"
            class="config-item"
            :class="configAvailability(config)"
            :data-testid="`deploy-unavailable-config-${config.id}`"
          >
            <span>{{ config['配置键'] }}</span>
            <span class="config-value">{{ config['配置值'] }}</span>
            <span class="basis-tag" :class="availabilityClass(config)">{{ config.status }}</span>
          </li>
          <li v-if="!unavailable.length" class="empty-inline">所有生产配置均已确认可用。</li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { freshRows, subscribeStore } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  availableProductionConfigs,
  configAvailability,
  linkedArtifactsForConfig,
  productionConfigChoices,
  sameBatchArtifacts,
} from '@/domain/deploy-basis'

const configRows = ref<EntryRow[]>([])
const artifactRows = ref<EntryRow[]>([])
const selectedId = ref<number | null>(null)

function refresh(): void {
  configRows.value = freshRows('config')
  artifactRows.value = freshRows('artifact')
}

let unsubscribe: (() => void) | null = null
onMounted(() => {
  refresh()
  unsubscribe = subscribeStore(() => refresh())
})
onUnmounted(() => {
  unsubscribe?.()
  unsubscribe = null
})

const choices = computed(() => productionConfigChoices(configRows.value))
const available = computed(() => availableProductionConfigs(configRows.value))
const unavailable = computed(() => choices.value.filter((row) => configAvailability(row) !== 'available'))

const selected = computed<EntryRow | null>(() => {
  const byChoice = choices.value.find((row) => Number(row.id) === selectedId.value)
  if (byChoice) return byChoice
  return available.value[0] ?? choices.value[0] ?? null
})

const linkedIds = computed(
  () => new Set(linkedArtifactsForConfig(selected.value, artifactRows.value).map((row) => Number(row.id))),
)

const batchArtifacts = computed(() => sameBatchArtifacts(artifactRows.value, selected.value))

function availabilityClass(row: EntryRow): string {
  const kind = configAvailability(row)
  return kind === 'available' ? 'tag-ok' : kind === 'withdrawn' ? 'tag-withdrawn' : 'tag-pending'
}

function availabilityText(row: EntryRow): string {
  const kind = configAvailability(row)
  if (kind === 'available') return '✓ 实际可用（已确认）'
  if (kind === 'withdrawn') return '✕ 已撤回，不可用'
  return '… 待确认，尚未生效'
}
</script>

<style scoped>
.deploy-basis-panel {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 16px 18px;
  margin: 18px 0;
}
.basis-head h3 {
  margin: 0 0 6px;
  font-size: 17px;
  color: #163e32;
}
.basis-head p {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--muted, #50665e);
  line-height: 1.6;
}
.basis-picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.basis-option {
  text-align: left;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 8px;
  background: #fbfdfb;
  padding: 10px 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 40px;
  font: inherit;
}
.basis-option:hover {
  border-color: #708c70;
}
.basis-option.active {
  border-color: #175849;
  box-shadow: 0 0 0 2px rgba(23, 88, 73, 0.18);
  background: #f1f7f2;
}
.basis-option-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.basis-key {
  font-weight: 700;
  color: #173c32;
  font-family: 'IBM Plex Mono', monospace;
  font-size: 13px;
}
.basis-value {
  font-size: 12px;
  color: #344e40;
  word-break: break-all;
}
.basis-meta {
  font-size: 11px;
  color: var(--muted, #50665e);
}
.basis-tag {
  font-size: 11px;
  padding: 1px 8px;
  border-radius: 999px;
  white-space: nowrap;
}
.tag-ok {
  background: #dcfce7;
  color: #166534;
}
.tag-pending {
  background: #fef3c7;
  color: #92400e;
}
.tag-withdrawn {
  background: #fee2e2;
  color: #b42318;
}
.basis-detail {
  border-top: 1px dashed var(--border, #cfdbd5);
  padding-top: 12px;
}
.basis-detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.basis-detail-title {
  font-weight: 700;
  color: #192e27;
  font-family: 'IBM Plex Mono', monospace;
  font-size: 14px;
  word-break: break-all;
}
.basis-availability {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
}
.basis-availability.tag-ok {
  background: #dcfce7;
  color: #166534;
}
.basis-availability.tag-withdrawn {
  background: #fee2e2;
  color: #b42318;
}
.basis-availability.tag-pending {
  background: #fef3c7;
  color: #92400e;
}
.basis-detail-meta {
  font-size: 12px;
  color: var(--muted, #50665e);
  margin: 6px 0 0;
}
.basis-warning {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b42318;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  margin: 10px 0 0;
}
.batch-title {
  font-size: 14px;
  margin: 14px 0 8px;
  color: #173c32;
}
.batch-artifact-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.batch-artifact {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  background: #fbfdfb;
}
.batch-artifact.linked {
  border-color: #708c70;
  background: #f1f7f2;
}
.artifact-path {
  font-family: 'IBM Plex Mono', monospace;
  color: #173c32;
  word-break: break-all;
}
.artifact-meta {
  color: var(--muted, #50665e);
  font-size: 12px;
}
.linked-tag {
  margin-left: auto;
  font-size: 11px;
  color: #166534;
  background: #dcfce7;
  border-radius: 999px;
  padding: 2px 8px;
}
.availability-board {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 12px;
  margin-top: 16px;
  border-top: 1px dashed var(--border, #cfdbd5);
  padding-top: 12px;
}
.availability-col h4 {
  margin: 0 0 8px;
  font-size: 13px;
  color: #173c32;
}
.config-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.config-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 8px;
  padding: 7px 10px;
  font-size: 12px;
  background: #fbfdfb;
}
.config-item.available {
  border-color: #9ec9a9;
}
.config-item.withdrawn {
  background: #fef2f2;
}
.config-item.pending {
  background: #fffbeb;
}
.config-item > span:first-child {
  font-weight: 700;
  font-family: 'IBM Plex Mono', monospace;
}
.config-value {
  color: var(--muted, #50665e);
  word-break: break-all;
  flex: 1;
  min-width: 120px;
}
.empty-inline {
  font-size: 12px;
  color: var(--muted, #50665e);
  margin: 4px 0;
}
</style>
