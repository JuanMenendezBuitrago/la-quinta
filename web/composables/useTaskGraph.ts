import type { StaffPerson } from "~/composables/useAuth";

export interface Task {
  id: string;
  title: string;
  details: string | null;
  assignees: StaffPerson[];
  /** Las que hay que hacer antes que esta. */
  dependsOnIds: string[];
  dueDate: string | null;
  dueTime: string | null;
  important: boolean;
  createdByName: string;
  doneAt: string | null;
  doneByName: string | null;
}

/** Las tareas agrupadas por enlaces, directos o a traves de otras; una suelta es un grupo de una. */
export function linkedGroups(tasks: Task[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const links = new Map(tasks.map((t) => [t.id, [] as string[]]));
  for (const t of tasks) {
    for (const id of t.dependsOnIds) {
      if (!byId.has(id)) continue;
      links.get(t.id)!.push(id);
      links.get(id)!.push(t.id);
    }
  }
  const seen = new Set<string>();
  const groups: Task[][] = [];
  for (const t of tasks) {
    if (seen.has(t.id)) continue;
    const ids = new Set([t.id]);
    for (const id of ids) links.get(id)!.forEach((other) => ids.add(other));
    ids.forEach((id) => seen.add(id));
    groups.push(tasks.filter((x) => ids.has(x.id)));
  }
  return groups;
}

/** Todas las que esperan a esa tarea, directamente o a traves de otras. */
export function dependentsOf(id: string, tasks: Task[]) {
  const result = new Set([id]);
  for (const current of result) {
    for (const t of tasks) if (t.dependsOnIds.includes(current)) result.add(t.id);
  }
  result.delete(id);
  return result;
}

/**
 * Orden de un grupo enlazado: a cada tarea, su paso (0 = se puede hacer ya) y las lineas entre
 * ellas. No se dibuja la linea que sobra: con A -> B -> C, la de A -> C no dice nada nuevo.
 */
export function chainLayout(tasks: Task[]) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const before = (t: Task) => t.dependsOnIds.flatMap((id) => byId.get(id) ?? []);
  const steps = new Map<string, number>();
  const stepOf = (t: Task): number => {
    if (!steps.has(t.id)) steps.set(t.id, Math.max(-1, ...before(t).map(stepOf)) + 1);
    return steps.get(t.id)!;
  };
  tasks.forEach(stepOf);
  // Las que no esperan a nadie, justo antes de la primera que las necesita: lineas mas cortas.
  for (const t of tasks) {
    if (before(t).length) continue;
    const after = tasks.filter((x) => x.dependsOnIds.includes(t.id)).map((x) => steps.get(x.id)!);
    if (after.length) steps.set(t.id, Math.min(...after) - 1);
  }
  const edges = tasks.flatMap((to) =>
    before(to)
      .filter((from) => !before(to).some((other) => other !== from && dependentsOf(from.id, tasks).has(other.id)))
      .map((from) => ({ from: from.id, to: to.id, done: !!from.doneAt }))
  );
  const rows = new Map<number, number>();
  const nodes = [...tasks]
    .sort((a, b) => steps.get(a.id)! - steps.get(b.id)!)
    .map((task) => {
      const step = steps.get(task.id)!;
      const row = rows.get(step) ?? 0;
      rows.set(step, row + 1);
      return { task, step, row };
    });
  return { nodes, edges, steps: Math.max(...steps.values()) + 1 };
}
