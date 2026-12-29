<template>
  <!-- Ficha de una tarea: marcarla (con candado si antes hay que hacer otra), que es, quien y cuando -->
  <article class="task" :class="{ important: task.important, done: task.doneAt }">
    <button
      class="check"
      :class="{ checked: task.doneAt, locked }"
      type="button"
      :disabled="busy || locked"
      :aria-label="action"
      :title="action"
      @click="emit('toggle')"
    >
      <component :is="locked ? Lock : Check" :size="18" :stroke-width="2" aria-hidden="true" />
    </button>
    <div class="task-info">
      <span class="task-title">
        <Flame v-if="task.important && !task.doneAt" class="flame" :size="16" :stroke-width="2" role="img" aria-label="Importante" />
        {{ task.title }}
      </span>
      <span v-if="task.doneAt" class="task-meta muted">{{ task.doneByName }} · {{ formatDateTime(task.doneAt) }}</span>
      <template v-else>
        <span v-if="task.details" class="task-details">{{ task.details }}</span>
        <span class="task-meta muted">
          <span v-if="dueLabel" class="due" :class="{ late }">
            <CalendarDays :size="14" :stroke-width="1.8" aria-hidden="true" />
            {{ dueLabel }}
          </span>
          <span v-if="task.assignees.length" class="people">
            <span v-for="p in task.assignees" :key="p.id" class="person">
              <UserAvatar :avatar="p.avatar" :name="p.name" :size="22" />
              {{ p.name }}
            </span>
          </span>
          <span v-else>Para quien pueda</span>
          <span v-if="locked" class="waiting">Después de {{ waitingText }}</span>
        </span>
      </template>
    </div>
    <button v-if="canEdit && !task.doneAt" class="edit" type="button" :aria-label="`Editar «${task.title}»`" title="Editar" aria-haspopup="dialog" @click="emit('edit')">
      <Pencil :size="18" :stroke-width="1.8" aria-hidden="true" />
    </button>
  </article>
</template>

<script setup lang="ts">
import { CalendarDays, Check, Flame, Lock, Pencil } from "lucide-vue-next";
import UserAvatar from "~/components/UserAvatar.vue";
import { useStoreTime } from "~/composables/useStoreTime";
import type { Task } from "~/composables/useTaskGraph";

/** waitingFor: titulos de las previas sin hacer. */
const props = defineProps<{ task: Task; dueLabel: string; late: boolean; waitingFor: string[]; busy: boolean; canEdit: boolean }>();
const emit = defineEmits<{ toggle: []; edit: [] }>();

const { formatDateTime } = useStoreTime();
const locked = computed(() => !props.task.doneAt && props.waitingFor.length > 0);
const waitingText = computed(() => props.waitingFor.map((t) => `«${t}»`).join(" y "));
const action = computed(() => {
  if (locked.value) return `Antes hay que hacer ${waitingText.value}`;
  return props.task.doneAt ? `Devolver «${props.task.title}» a pendientes` : `Marcar «${props.task.title}» como hecha`;
});
</script>

<style scoped>
.task {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 12px;
  align-items: start;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}
.task:not(.done).important { border-left: 3px solid var(--danger); }
.check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 2px solid var(--field-border);
  border-radius: 50%;
  background: transparent;
  color: transparent;
  cursor: pointer;
}
.check:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
.check.checked, .check.checked:hover:not(:disabled) { border-color: var(--accent); background: var(--accent); color: var(--bg); }
.check:disabled { opacity: 0.5; cursor: default; }
.check.locked { border-style: dashed; color: var(--text-muted); opacity: 1; }
.waiting { display: inline-flex; align-items: center; gap: 5px; overflow-wrap: anywhere; }
.check:focus-visible, .edit:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.task-info { display: flex; flex-direction: column; gap: 4px; min-width: 0; min-height: 40px; justify-content: center; }
.task-title { font-weight: 600; overflow-wrap: anywhere; }
.flame { color: var(--danger); vertical-align: -2px; }
.done .task-title { color: var(--text-muted); text-decoration: line-through; }
.task-details { font-size: 14px; white-space: pre-line; overflow-wrap: anywhere; }
.task-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 13px; }
.task-meta .late { color: var(--danger); font-weight: 600; }
.due, .person { display: inline-flex; align-items: center; gap: 5px; }
.people { display: inline-flex; flex-wrap: wrap; gap: 4px 10px; }
.edit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.edit:hover { color: var(--accent); }
</style>
