import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { flattenDepartmentsForSelect } from "./services/departments.js";
import { ReportService } from "./services/report.js";
import type { Department, ReportRequest } from "./types.js";
import { VibecodeClient } from "./vibecode/client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");

const apiKey = process.env.VIBE_API_KEY;
if (!apiKey) {
  console.error("VIBE_API_KEY is required");
  process.exit(1);
}

const client = new VibecodeClient(apiKey);
let portal = process.env.PORTAL_HOST ?? "";
let reportService: ReportService | null = null;

async function bootstrap(): Promise<void> {
  if (!portal) {
    portal = await client.getPortal();
  }
  reportService = new ReportService(client, portal);
}

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(publicDir));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/config", (_req, res) => {
  res.json({ portal });
});

app.get("/api/departments", async (_req, res, next) => {
  try {
    const departments = await client.getList<Department>("/v1/departments");
    res.json({ departments: flattenDepartmentsForSelect(departments) });
  } catch (e) {
    next(e);
  }
});

app.post("/api/report", async (req, res, next) => {
  try {
    const body = req.body as ReportRequest;
    if (!body.dateFrom || !body.dateTo) {
      res.status(400).json({ error: "Период обязателен: укажите дату начала и дату конца" });
      return;
    }
    if (body.dateFrom > body.dateTo) {
      res.status(400).json({ error: "Дата начала не может быть позже даты конца" });
      return;
    }

    const rows = await reportService!.buildReport({
      dateFrom: body.dateFrom,
      dateTo: body.dateTo,
      departmentId: body.departmentId ?? null,
    });

    const summaryMap = new Map<string, { executorName: string; executorUrl: string; factPeriodHours: number; factTotalHours: number; planHours: number }>();
    for (const r of rows) {
      const key = r.executorId;
      const s = summaryMap.get(key);
      if (s) {
        s.factPeriodHours += r.factPeriodHours;
        s.factTotalHours += r.factTotalHours;
        if (r.planHours != null) s.planHours += r.planHours;
      } else {
        summaryMap.set(key, {
          executorName: r.executorName,
          executorUrl: r.executorUrl,
          factPeriodHours: r.factPeriodHours,
          factTotalHours: r.factTotalHours,
          planHours: r.planHours ?? 0,
        });
      }
    }
    const summary = [...summaryMap.values()].sort((a, b) => a.executorName.localeCompare(b.executorName, "ru"));

    res.json({ rows, summary, portal });
  } catch (e) {
    next(e);
  }
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  const message = err instanceof Error ? err.message : "Internal error";
  res.status(500).json({ error: message });
});

const port = Number(process.env.PORT ?? 3000);

bootstrap()
  .then(() => {
    app.listen(port, () => {
      console.log(`Task labor report listening on :${port} (portal: ${portal})`);
    });
  })
  .catch((e) => {
    console.error("Bootstrap failed", e);
    process.exit(1);
  });
