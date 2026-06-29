import type { Department, ReportRequest, ReportRow, TaskTimeEntry, UserBrief } from "../types.js";
import { VibecodeClient } from "../vibecode/client.js";
import { collectDepartmentIds } from "./departments.js";

function parseDateOnly(iso: string): string {
  return iso.slice(0, 10);
}

function formatDateOnly(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function inPeriod(dateIso: string, from: string, to: string): boolean {
  const d = parseDateOnly(dateIso);
  return d >= from && d <= to;
}

function secondsToHours(seconds: number): number {
  return Math.round((seconds / 3600) * 10) / 10;
}

/** In-memory cache for per-task time entries — avoids redundant API calls across reports */
const totalSecondsCache = new Map<string, { ts: number; entries: TaskTimeEntry[] }>();
/** Cache TTL — 5 minutes; totalSeconds rarely changes between report runs */
const CACHE_TTL = 5 * 60 * 1000;

/**
 * Run async `fn` on `items` with at most `limit` concurrent invocations.
 * Processes items in sequential batches, awaiting each batch via Promise.all.
 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    const batch = await Promise.all(items.slice(i, i + limit).map(fn));
    results.push(...batch);
  }
  return results;
}

/** Фамилия Имя */
function formatUserName(user: UserBrief): string {
  const last = user.lastName?.trim() ?? "";
  const first = user.name?.trim() ?? "";
  if (last && first) return `${last} ${first}`;
  return last || first || String(user.id);
}

const STATUS_LABELS: Record<string, string> = {
  "1": "Новая",
  "2": "Ждёт выполнения",
  "3": "Выполняется",
  "4": "Ожидает контроля",
  "5": "Завершена",
  "6": "Отложена",
  "7": "Отклонена",
};

function statusLabel(status: string | undefined | null): string {
  return STATUS_LABELS[status ?? ""] ?? `Статус #${status}`;
}

function planHoursFromEstimate(secondsStr: string | undefined | null): number | null {
  if (secondsStr == null || secondsStr === "" || secondsStr === "0") return null;
  const sec = Number(secondsStr);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  return secondsToHours(sec);
}

export class ReportService {
  constructor(
    private readonly client: VibecodeClient,
    private readonly portal: string,
  ) {}

  taskUrl(taskId: string): string {
    return `https://${this.portal}/company/personal/user/0/tasks/task/view/${taskId}/`;
  }

  projectUrl(groupId: string): string {
    return `https://${this.portal}/workgroups/group/${groupId}/`;
  }

  userUrl(userId: string): string {
    return `https://${this.portal}/company/personal/user/${userId}/`;
  }

  async buildReport(req: ReportRequest): Promise<ReportRow[]> {
    const { dateFrom, dateTo, departmentId } = req;

    let allowedUserIds: Set<string> | null = null;
    if (departmentId != null) {
      const departments = await this.client.getList<Department>("/v1/departments");
      const deptIds = [...collectDepartmentIds(departmentId, departments)];
      const users = await this.client.searchUsers({ departmentId: deptIds });
      allowedUserIds = new Set(users.map((u) => String(u.id)));
    }

    const periodEntries = await this.fetchTimeEntriesInParallel(dateFrom, dateTo);

    const filtered = periodEntries.filter((e) => {
      if (!inPeriod(e.createdDate, dateFrom, dateTo)) return false;
      if (allowedUserIds && !allowedUserIds.has(String(e.userId))) return false;
      return true;
    });

    const groups = new Map<string, { taskId: string; userId: string; periodSeconds: number }>();

    for (const e of filtered) {
      const key = `${e.taskId}:${e.userId}`;
      const sec = Number(e.seconds) || 0;
      const existing = groups.get(key);
      if (existing) {
        existing.periodSeconds += sec;
      } else {
        groups.set(key, { taskId: String(e.taskId), userId: String(e.userId), periodSeconds: sec });
      }
    }

    if (groups.size === 0) return [];

    const taskIds = [...new Set([...groups.values()].map((g) => g.taskId))];
    const userIds = [...new Set([...groups.values()].map((g) => g.userId))];

    const [tasks, users, totalSecondsByKey] = await Promise.all([
      this.client.batchGetTasks(taskIds),
      this.loadUsers(userIds),
      this.loadTotalSeconds(taskIds, groups),
    ]);

    const rows: ReportRow[] = [];

    for (const g of groups.values()) {
      const task = tasks.get(g.taskId);
      const user = users.get(g.userId);
      const groupId = task?.groupId ? String(task.groupId) : "";
      const projectName = task?.group?.name ?? (groupId ? `Проект #${groupId}` : "—");

      rows.push({
        taskId: g.taskId,
        taskTitle: task?.title ?? `Задача #${g.taskId}`,
        taskUrl: this.taskUrl(g.taskId),
        projectName,
        projectUrl: groupId ? this.projectUrl(groupId) : "",
        statusName: statusLabel(task?.status),
        executorId: g.userId,
        executorName: user ? formatUserName(user) : `Пользователь #${g.userId}`,
        executorUrl: this.userUrl(g.userId),
        factPeriodHours: secondsToHours(g.periodSeconds),
        factTotalHours: secondsToHours(totalSecondsByKey.get(`${g.taskId}:${g.userId}`) ?? g.periodSeconds),
        planHours: planHoursFromEstimate(task?.timeEstimate),
      });
    }

    rows.sort((a, b) => {
      const u = a.executorName.localeCompare(b.executorName, "ru");
      if (u !== 0) return u;
      return a.taskTitle.localeCompare(b.taskTitle, "ru");
    });

    return rows;
  }

  /**
   * Fetch time entries for the queried date range via parallel sub-range queries.
   * Splits into up to 5 parts (each at least 10 days) to avoid one huge pagination chain.
   */
  private async fetchTimeEntriesInParallel(from: string, to: string): Promise<TaskTimeEntry[]> {
    const parts: { from: string; to: string }[] = [];
    const f = new Date(from);
    const t = new Date(to);
    const days = Math.ceil((t.getTime() - f.getTime()) / 86400000) + 1;
    const partDays = Math.max(10, Math.ceil(days / 5));

    for (let d = new Date(f); d <= t; d.setDate(d.getDate() + partDays)) {
      const pFrom = formatDateOnly(d);
      const pEnd = new Date(d);
      pEnd.setDate(pEnd.getDate() + partDays - 1);
      const pTo = pEnd > t ? to : formatDateOnly(pEnd);
      parts.push({ from: pFrom, to: pTo });
    }

    const pResults = await Promise.all(
      parts.map((p) => this.client.getList<TaskTimeEntry>("/v1/task-time", { from: p.from, to: p.to })),
    );

    return pResults.flat();
  }

  private async loadUsers(userIds: string[]): Promise<Map<string, UserBrief>> {
    const map = new Map<string, UserBrief>();
    const chunkSize = 50;

    for (let i = 0; i < userIds.length; i += chunkSize) {
      const chunk = userIds.slice(i, i + chunkSize);
      const calls = chunk.map((id) => ({
        id: `u_${id}`,
        entity: "users",
        action: "get" as const,
        entityId: id,
        params: { select: ["id", "name", "lastName"] },
      }));

      const results = await this.client.batch<Record<string, unknown>>(calls);
      for (const val of Object.values(results)) {
        const raw = Array.isArray(val) ? val[0] : val;
        const uid = raw?.id ?? raw?.ID;
        if (uid != null) {
          map.set(String(uid), {
            id: uid,
            name: raw?.name ?? raw?.NAME,
            lastName: raw?.lastName ?? raw?.LAST_NAME,
          });
        }
      }
    }
    return map;
  }

  /**
   * Load total seconds (all time) per task+user via per-task endpoint
   * `/v1/tasks/{taskId}/time`. Uses in-memory cache (5min TTL) and
   * mapLimit(10) to respect API's ~10 concurrent connection limit.
   */
  private async loadTotalSeconds(
    taskIds: string[],
    groups: Map<string, { taskId: string; userId: string; periodSeconds: number }>,
  ): Promise<Map<string, number>> {
    const neededUsers = new Map<string, Set<string>>();
    for (const g of groups.values()) {
      const set = neededUsers.get(g.taskId) ?? new Set();
      set.add(g.userId);
      neededUsers.set(g.taskId, set);
    }

    const now = Date.now();
    const uncached: string[] = [];
    for (const id of taskIds) {
      const cached = totalSecondsCache.get(id);
      if (!cached || now - cached.ts > CACHE_TTL) {
        uncached.push(id);
      }
    }

    if (uncached.length > 0) {
      const results = await mapLimit(uncached, 10, (taskId) =>
        this.client.get<TaskTimeEntry[]>(`/v1/tasks/${taskId}/time`),
      );
      for (let i = 0; i < uncached.length; i++) {
        totalSecondsCache.set(uncached[i], { ts: now, entries: results[i] ?? [] });
      }
    }

    const totals = new Map<string, number>();
    for (const id of taskIds) {
      const cached = totalSecondsCache.get(id);
      if (!cached) continue;
      const taskNeededUsers = neededUsers.get(id) ?? new Set();
      for (const e of cached.entries) {
        const uid = String(e.userId);
        if (!taskNeededUsers.has(uid)) continue;
        const key = `${id}:${uid}`;
        totals.set(key, (totals.get(key) ?? 0) + (Number(e.seconds) || 0));
      }
    }

    return totals;
  }
}
