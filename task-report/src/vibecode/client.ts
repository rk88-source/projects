import { createRequire } from "node:module";
import type { VibeListResponse, VibeSingleResponse } from "../types.js";

const BASE_URL = process.env.VIBECODE_API_URL ?? "https://vibecode.bitrix24.tech";

try {
  const _require = createRequire(import.meta.url);
  const { Agent, setGlobalDispatcher } = _require("undici");
  setGlobalDispatcher(new Agent({ connections: 200 }));
} catch {
  /* undici not available, using default connection pool */
}

export interface BatchCall {
  id: string;
  entity: string;
  action: string;
  entityId?: string;
  params?: Record<string, unknown>;
}

export class VibecodeClient {
  constructor(private readonly apiKey: string) {}

  /** Execute a batch of API calls via POST /v1/batch */
  async batch<T>(calls: BatchCall[]): Promise<Record<string, T>> {
    const res = await fetch(`${BASE_URL}/v1/batch`, {
      method: "POST",
      headers: {
        "X-Api-Key": this.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ calls }),
    });
    const body = (await res.json()) as {
      success: boolean;
      data?: { results?: Record<string, T> };
      error?: { message?: string };
    };
    if (!res.ok || !body.success || !body.data?.results) {
      throw new Error(`Batch: ${body.error?.message ?? res.statusText}`);
    }
    return body.data.results;
  }

  async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const url = new URL(path.startsWith("http") ? path : `${BASE_URL}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }
    const res = await fetch(url, {
      headers: { "X-Api-Key": this.apiKey },
    });
    const body = (await res.json()) as { success?: boolean; error?: { message?: string }; data?: T };
    if (!res.ok || body.success === false) {
      const msg = body.error?.message ?? res.statusText;
      throw new Error(`Vibecode API ${path}: ${msg}`);
    }
    return body.data as T;
  }

  async getList<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T[]> {
    const items: T[] = [];
    let offset = 0;
    const limit = 50;
    let total: number | undefined;

    for (;;) {
      const page = await this.getRawList<T>(path, { ...query, limit, offset });
      items.push(...page.data);
      total = page.meta?.total ?? total;

      const pageSize = page.data.length;
      if (pageSize === 0) break;
      if (total != null && items.length >= total) break;
      if (page.meta?.hasMore === false && (total == null || items.length < total)) {
        if (pageSize < limit) break;
        offset += pageSize;
        continue;
      }
      if (page.meta?.hasMore === false) break;

      offset += pageSize;
      if (offset > 20000) break;
    }

    return items;
  }

  async getRawList<T>(
    path: string,
    query?: Record<string, string | number | undefined>,
  ): Promise<VibeListResponse<T>> {
    const url = new URL(path.startsWith("http") ? path : `${BASE_URL}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }
    const res = await fetch(url, { headers: { "X-Api-Key": this.apiKey } });
    const body = (await res.json()) as VibeListResponse<T> & {
      error?: { message?: string };
    };
    if (!res.ok || body.success === false) {
      throw new Error(`Vibecode API ${path}: ${body.error?.message ?? res.statusText}`);
    }
    return body;
  }

  async searchUsers(filter: Record<string, unknown>): Promise<import("../types.js").UserBrief[]> {
    const res = await fetch(`${BASE_URL}/v1/users/search`, {
      method: "POST",
      headers: {
        "X-Api-Key": this.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ filter, limit: 5000 }),
    });
    const body = (await res.json()) as {
      success: boolean;
      data?: import("../types.js").UserBrief[];
      error?: { message?: string };
    };
    if (!res.ok || !body.success) {
      throw new Error(`Users search: ${body.error?.message ?? res.statusText}`);
    }
    return body.data ?? [];
  }

  async batchGetTasks(taskIds: string[]): Promise<Map<string, import("../types.js").TaskInfo>> {
    const map = new Map<string, import("../types.js").TaskInfo>();
    const chunkSize = 50;

    for (let i = 0; i < taskIds.length; i += chunkSize) {
      const chunk = taskIds.slice(i, i + chunkSize);
      const calls: BatchCall[] = chunk.map((id) => ({
        id: `t_${id}`,
        entity: "tasks",
        action: "get",
        entityId: id,
        params: { select: ["id", "title", "groupId", "stageId", "timeEstimate", "group", "status"] },
      }));

      const results = await this.batch<import("../types.js").TaskInfo>(calls);
      for (const task of Object.values(results)) {
        if (task?.id) map.set(String(task.id), task);
      }
    }

    return map;
  }

  async getPortal(): Promise<string> {
    const res = await fetch(`${BASE_URL}/v1/me`, {
      headers: { "X-Api-Key": this.apiKey },
    });
    const body = (await res.json()) as VibeSingleResponse<{ portal: string }>;
    if (!body.success) throw new Error("Failed to load portal info");
    return body.data.portal;
  }
}
