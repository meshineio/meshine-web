<script setup lang="ts">
/**
 * The tab strip of every app and site, all with the one look: the open tab is the page's colour
 * and runs into it, the others lie flat on the bar. Colours are the --tab-* variables (theme.css).
 * It must sit on the bar's bottom edge, over its line, for the open tab to meet the page.
 */
import { computed, ref, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useTabScroll } from '@/composables/useTabScroll'
import { REMOTE_FILE_TYPE } from '@/utils/remoteFileDrag'

interface TabStripTab {
  id: number
  label: string
  /** Shows the amber unsaved-changes dot before the label (TextEditor only). */
  dirty?: boolean
  /** Italicizes the label for VS Code-style "preview" tabs (TextEditor only). */
  preview?: boolean
}

const props = defineProps<{
  tabs: TabStripTab[]
  activeId: number | null
  newTabTitle: string
  /** Lets tabs be dragged out (TextEditor drops them into a split pane). */
  draggableTabs?: boolean
  /** The terminal's tabs: dragged into order, and with a menu. */
  terminal?: boolean
}>()

const emit = defineEmits<{
  switch: [id: number]
  close: [id: number, event?: MouseEvent]
  add: []
  'drag-start': [id: number]
  /** Of the terminal's tabs, by index. */
  move: [from: number, to: number]
  'tab-menu': [id: number, event: MouseEvent]
}>()

const draggable = computed(() => props.draggableTabs || props.terminal)
// The terminal tab being dragged, and the one it's over, by index.
const dragFrom = ref<number | null>(null)
const dragOver = ref<number | null>(null)
// Holding a dragged file over a tab shows that tab, to drop the file in it.
let hoverTimer: number | undefined
let hoverTab: number | null = null
function onTabDragEnter(id: number, e: DragEvent) {
  const types = e.dataTransfer?.types ?? []
  if (!types.includes(REMOTE_FILE_TYPE) && !types.includes('Files')) return
  if (id === hoverTab) return
  clearTimeout(hoverTimer)
  hoverTab = id
  if (id !== props.activeId) hoverTimer = window.setTimeout(() => emit('switch', id), 500)
}
function onTabDragLeave(id: number, e: DragEvent) {
  dragOver.value = null
  // The next tab is entered before this one is left.
  if (id !== hoverTab || (e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) return
  clearTimeout(hoverTimer)
  hoverTab = null
}
onUnmounted(() => clearTimeout(hoverTimer))

function onTabDragOver(index: number, e: DragEvent) {
  if (dragFrom.value === null && e.dataTransfer?.types.includes('Files')) {
    // Dropped on the tab itself, the browser would leave the app to open it.
    e.preventDefault()
    e.dataTransfer.dropEffect = 'none'
  }
  if (dragFrom.value === null) return
  e.preventDefault()
  dragOver.value = index
}
function onTabDrop(index: number, e: DragEvent) {
  if (dragFrom.value === null) return
  e.preventDefault()
  emit('move', dragFrom.value, index)
  endTabDrag()
}
function endTabDrag() {
  dragFrom.value = null
  dragOver.value = null
}

const { tabsListRef, tabsScrollLeft, tabsScrollMax, updateTabsScroll, scrollTabsBy } = useTabScroll()

const tabButtonElMap = new Map<number, HTMLElement>()
function setTabButtonEl(id: number, el: Element | null) {
  if (el) tabButtonElMap.set(id, el as HTMLElement)
  else tabButtonElMap.delete(id)
}

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  updateTabsScroll()
  if (tabsListRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateTabsScroll)
    resizeObserver.observe(tabsListRef.value)
  }
})
onUnmounted(() => resizeObserver?.disconnect())

// Scroll the active tab into view whenever it changes. The second tick is for the chevrons, which
// take room from the list as they appear.
watch(
  () => [props.tabs.length, props.activeId] as const,
  () => {
    nextTick(() => {
      updateTabsScroll()
      nextTick(() => {
        if (props.activeId === null) return
        tabButtonElMap.get(props.activeId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    })
  },
)

function onTabsWheel(event: WheelEvent) {
  // Tabs only scroll horizontally, but a normal mouse wheel emits vertical
  // delta — remap it so tabs scroll without needing shift held.
  if (event.deltaY === 0) return
  ;(event.currentTarget as HTMLElement).scrollBy({ left: event.deltaY })
  event.preventDefault()
}

// A prevented mousedown keeps focus where it is (the terminal/textarea), but
// it also blocks a native drag from ever starting — so draggable tabs let it
// through and switch on click instead (a drag never fires one), which also
// keeps the drag from first swapping out the tab the user is dragging beside.
function onTabMouseDown(id: number, e: MouseEvent) {
  if (!draggable.value || e.button === 1) e.preventDefault()
  if ((e.target as HTMLElement | null)?.closest('.tab-close')) return
  if (e.button === 1) {
    emit('close', id, e)
    return
  }
  if (!draggable.value) emit('switch', id)
}

function onTabDragStart(tab: TabStripTab, index: number, e: DragEvent) {
  if (props.terminal) dragFrom.value = index
  e.dataTransfer?.setData('text/plain', tab.label)
  emit('drag-start', tab.id)
}
</script>

<template>
  <div class="tab-bar">
    <button
      v-if="tabsScrollMax > 0"
      class="tab-scroll-btn"
      :disabled="tabsScrollLeft <= 0"
      @click="scrollTabsBy(-160)"
    ><i class="bi bi-chevron-left"></i></button>
    <div
      ref="tabsListRef"
      class="tabs-list"
      @wheel="onTabsWheel"
      @scroll="updateTabsScroll"
    >
      <button
        v-for="(tab, index) in tabs"
        :key="tab.id"
        :ref="(el) => setTabButtonEl(tab.id, el as Element | null)"
        class="tab-item"
        :class="{ 'tab-active': tab.id === activeId, 'tab-preview': tab.preview,
          'tab-drop-before': index === dragOver && dragFrom! > index,
          'tab-drop-after': index === dragOver && dragFrom! < index,
        }"
        :draggable="draggable"
        :title="tab.label"
        @mousedown="onTabMouseDown(tab.id, $event)"
        @mouseup.prevent
        @click="draggable && emit('switch', tab.id)"
        @dragstart="onTabDragStart(tab, index, $event)"
        @dragenter="onTabDragEnter(tab.id, $event)"
        @dragover="onTabDragOver(index, $event)"
        @dragleave="onTabDragLeave(tab.id, $event)"
        @drop="onTabDrop(index, $event)"
        @dragend="endTabDrag"
        @contextmenu.prevent="terminal && emit('tab-menu', tab.id, $event)"
      >
        <span v-if="tab.dirty" class="tab-dot"></span>
        <span class="tab-label">{{ tab.label }}</span>
        <span
          class="tab-close"
          role="button"
          :title="`Close ${tab.label}`"
          @click.stop="emit('close', tab.id, $event)"
        >&times;</span>
      </button>
    </div>
    <button
      v-if="tabsScrollMax > 0"
      class="tab-scroll-btn"
      :disabled="tabsScrollLeft >= tabsScrollMax"
      @click="scrollTabsBy(160)"
    ><i class="bi bi-chevron-right"></i></button>
    <!-- Beside the list rather than in it, so that it never scrolls away or covers a tab. -->
    <button class="tab-add" :title="newTabTitle" @click="emit('add')">+</button>
  </div>
</template>

<style scoped>
.tab-bar {
  --tab-hover: color-mix(in srgb, var(--tab-fg) 9%, transparent);
  display: flex;
  align-items: center;
  overflow: hidden;
  flex: 1 1 auto;
  min-width: 0;
}

.tabs-list {
  display: flex;
  /* No wider than its tabs, for the + to follow the last. */
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  /* The strip sits in a window titlebar and its empty space is the drag
     handle. As a scroller it would otherwise claim finger drags for itself
     and cancel the window move; the chevron buttons still scroll it. */
  touch-action: none;
}
.tabs-list::-webkit-scrollbar { display: none; }

/* Equal widths, shrinking to fit as more tabs are added. width as well as flex-basis: Firefox
   sizes a strip that hugs its tabs by width alone, and comes out too narrow for them. */
.tab-item {
  flex: 0 1 180px;
  width: 180px;
  min-width: 80px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 6px 0 10px;
  height: 36px;
  background: transparent;
  border: none;
  border-radius: 6px 6px 0 0;
  color: var(--tab-muted);
  font-size: 0.8rem;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  transition: background 0.12s, color 0.12s;
}
.tab-item:hover { background: var(--tab-hover); color: var(--tab-fg); }
.tab-item.tab-active { background: var(--tab-page); color: var(--tab-fg); }
.tab-item.tab-preview .tab-label { font-style: italic; }
.tab-item.tab-drop-before { box-shadow: inset 2px 0 0 var(--tab-fg); }
.tab-item.tab-drop-after { box-shadow: inset -2px 0 0 var(--tab-fg); }

.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f59e0b;
  flex-shrink: 0;
}

.tab-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
  white-space: nowrap;
}

.tab-close {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  color: inherit;
  font-size: 1rem;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.5;
  transition: opacity 0.1s, background 0.1s;
  user-select: none;
}
.tab-close:hover { opacity: 1; background: color-mix(in srgb, var(--tab-fg) 15%, transparent); }

.tab-scroll-btn,
.tab-add {
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--tab-muted);
  font-size: 0.65rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.12s, color 0.12s;
}
.tab-add { margin-left: 2px; font-size: 1.1rem; }
.tab-scroll-btn:hover:not(:disabled),
.tab-add:hover { background: var(--tab-hover); color: var(--tab-fg); }
.tab-scroll-btn:disabled { opacity: 0.25; cursor: default; }

/* Fingers need more to hit. */
@media (pointer: coarse) {
  .tab-scroll-btn,
  .tab-add { flex-basis: 36px; width: 36px; height: 36px; }
}
</style>
