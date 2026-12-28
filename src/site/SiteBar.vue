<script setup lang="ts" generic="T extends { id: number; label: string }">
import { ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import TabStrip from '@/components/TabStrip.vue'
import { useAuthStore } from '@/stores/auth'
import { useMachinesStore } from '@/stores/machines'

// A site's top bar: its tabs, a menu to open one on any machine, and signing out.
const props = defineProps<{
  name: string
  tabs: T[]
  /** Null on the machine list, which shows no tabs: they stay open, behind it. */
  activeId: number | null
  /** Over a white page: its tabs in light colours. */
  light?: boolean
  /** The terminal's tabs: see TabStrip. */
  terminal?: boolean
  /** Lets tabs be dragged out: see TabStrip. */
  draggableTabs?: boolean
  /** The menu's name, shown on its button. */
  menuLabel?: string
  /** Asked on Sign out, which goes on only if true. */
  beforeSignOut?: () => Promise<boolean>
}>()
const emit = defineEmits<{
  switch: [id: number]
  close: [id: number]
  /** A new tab: on realm, or the active tab's machine. */
  add: [realm?: string]
  move: [from: number, to: number]
  'tab-menu': [id: number, event: MouseEvent]
  'drag-start': [id: number]
}>()

const router = useRouter()
const authStore = useAuthStore()
const machinesStore = useMachinesStore()

const signingOut = ref(false)
async function signOut() {
  if (props.beforeSignOut && !(await props.beforeSignOut())) return
  signingOut.value = true
  try {
    await authStore.logout()
  } finally {
    signingOut.value = false
    router.push('/login')
  }
}
</script>

<template>
  <header class="site-bar" :class="{ 'site-bar--tabs': activeId !== null, 'site-bar--light': light }">
    <RouterLink to="/" class="site-brand">Deskconn <span>{{ name }}</span></RouterLink>
    <div v-if="activeId !== null" class="site-tabs-row">
      <TabStrip
        class="site-tabs"
        :tabs="tabs"
        :active-id="activeId"
        :terminal="terminal"
        :draggable-tabs="draggableTabs"
        new-tab-title="New tab on this machine"
        @switch="emit('switch', $event)"
        @close="(id) => emit('close', id)"
        @add="emit('add')"
        @move="(from, to) => emit('move', from, to)"
        @tab-menu="(id, e) => emit('tab-menu', id, e)"
        @drag-start="emit('drag-start', $event)"
      />
      <div class="dropdown">
        <button
          class="site-menu-btn"
          :title="menuLabel ?? 'New tab on…'"
          :aria-label="menuLabel ?? 'New tab on another machine'"
          data-bs-toggle="dropdown"
          data-bs-popper-config='{"strategy":"fixed"}'
          aria-expanded="false"
        >
          {{ menuLabel }} <i class="bi bi-chevron-down"></i>
        </button>
        <ul class="dropdown-menu">
          <slot name="machines">
            <li v-for="m in machinesStore.desktops" :key="m.realm">
              <button class="dropdown-item" @click="emit('add', m.realm)">
                <span aria-hidden="true">{{ m.icon }}</span> {{ m.name }}
              </button>
            </li>
          </slot>
          <slot name="menu" />
        </ul>
      </div>
    </div>
    <span class="site-user" :title="authStore.user?.email">{{ authStore.user?.email }}</span>
    <button class="site-signout" :disabled="signingOut" @click="signOut">Sign out</button>
  </header>
</template>

<style scoped>
.site-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  /* As tall without tabs, on the machine list, as with them. */
  min-height: 49px;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  /* Same navy as OverviewGrid, so the bar and the Machines page read as one. */
  background: #0f172a;
}

.site-brand {
  flex-shrink: 0;
  font-weight: 700;
  color: #fff;
  text-decoration: none;
}

.site-brand:hover {
  color: #fff;
}

.site-brand span {
  color: var(--theme-accent-light);
}

.site-tabs-row {
  display: flex;
  align-items: center;
  min-width: 0;
}

.site-tabs {
  flex: 0 1 auto;
}

/* Bootstrap's menu, looking as the apps' own (EmbeddedDesktopFiles' .entry-dropdown). */
.site-tabs-row .dropdown-menu {
  padding: 0.3rem;
  border: 1px solid var(--ui-line, rgba(0, 0, 0, 0.08));
  border-radius: 12px;
  background: var(--ui-bg, #fff);
  box-shadow:
    0 8px 28px rgba(0, 0, 0, 0.14),
    0 2px 8px rgba(0, 0, 0, 0.07);
  animation: site-menu-pop 0.13s var(--ease-out);
}

.site-tabs-row :deep(.dropdown-item) {
  padding: 0.55rem 0.7rem;
  border-radius: 8px;
  color: var(--ui-strong, #21313f);
  font-size: 0.85rem;
  font-weight: 600;
  transition: background 0.12s;
}

.site-tabs-row :deep(.dropdown-item:hover),
.site-tabs-row :deep(.dropdown-item:focus),
.site-tabs-row :deep(.dropdown-item:active) {
  background: var(--ui-hover, #f1f5f9);
  color: var(--ui-strong, #21313f);
}

.site-tabs-row :deep(.dropdown-divider) {
  margin: 0.2rem 0.5rem;
  border-color: var(--ui-line, #e2e8f0);
  opacity: 1;
}

/* Not dropdown-pop: Popper places the menu with transform, which that would override. */
@keyframes site-menu-pop {
  from {
    opacity: 0;
    translate: 0 -4px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .site-tabs-row .dropdown-menu {
    animation-name: site-menu-fade;
  }
}

@keyframes site-menu-fade {
  from {
    opacity: 0;
  }
}

.site-menu-btn {
  white-space: nowrap;
  border: none;
  border-radius: 4px;
  background: none;
  color: #a9a9a9;
  font-size: 0.7rem;
  padding: 0.35rem 0.45rem;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}

.site-menu-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #e2e8f0;
}

.site-user {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #94a3b8;
  font-size: 0.875rem;
}

.site-signout {
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 6px;
  background: transparent;
  color: #e2e8f0;
  font-size: 0.875rem;
  padding: 0.2rem 0.65rem;
  cursor: pointer;
  transition: background 0.12s;
}

.site-signout:hover {
  background: rgba(255, 255, 255, 0.1);
}

/* With a tab open: in the tabs' colours, which stand on its bottom edge. */
.site-bar--tabs {
  padding-bottom: 0;
  border-bottom-color: color-mix(in srgb, var(--tab-fg) 12%, var(--tab-bar));
  background: var(--tab-bar);
}

.site-bar--light {
  --tab-page: #fff;
  --tab-bar: #e8ecf1;
  --tab-fg: #0f172a;
  --tab-muted: #475569;
}

.site-bar--tabs .site-tabs-row {
  align-self: flex-end;
  /* Over the bar's line, which the open tab hides. */
  margin-bottom: -1px;
}

.site-bar--tabs .site-brand {
  color: var(--tab-fg);
}

.site-bar--light .site-brand span {
  color: var(--theme-accent);
}

.site-bar--tabs :is(.site-user, .site-signout, .site-menu-btn) {
  color: var(--tab-muted);
}

.site-bar--tabs .site-signout {
  border-color: color-mix(in srgb, var(--tab-fg) 25%, transparent);
}

.site-bar--tabs :is(.site-signout, .site-menu-btn):hover {
  background: color-mix(in srgb, var(--tab-fg) 9%, transparent);
  color: var(--tab-fg);
}

/* Phones: the tabs get a row of their own. */
@media (max-width: 767px) {
  .site-bar {
    flex-wrap: wrap;
  }

  .site-tabs-row {
    order: 1;
    width: 100%;
  }

  .site-tabs,
  .site-tabs :deep(.tabs-list) {
    flex-grow: 1;
  }

  .site-user {
    display: none;
  }

  .site-signout {
    margin-left: auto;
  }
}
</style>
