import type { Department } from "../types.js";

export function collectDepartmentIds(rootId: number, departments: Department[]): Set<number> {
  const byParent = new Map<number, Department[]>();
  for (const d of departments) {
    if (d.parentId != null) {
      const list = byParent.get(d.parentId) ?? [];
      list.push(d);
      byParent.set(d.parentId, list);
    }
  }

  const result = new Set<number>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    result.add(id);
    const children = byParent.get(id) ?? [];
    for (const child of children) stack.push(child.id);
  }
  return result;
}

export function flattenDepartmentsForSelect(departments: Department[]): Array<{ id: number; name: string; depth: number }> {
  const byParent = new Map<number | "root", Department[]>();
  for (const d of departments) {
    const key = d.parentId ?? "root";
    const list = byParent.get(key) ?? [];
    list.push(d);
    byParent.set(key, list);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name, "ru"));
  }

  const out: Array<{ id: number; name: string; depth: number }> = [];

  function walk(parentKey: number | "root", depth: number) {
    for (const d of byParent.get(parentKey) ?? []) {
      out.push({ id: d.id, name: d.name, depth });
      walk(d.id, depth + 1);
    }
  }

  walk("root", 0);
  return out;
}
