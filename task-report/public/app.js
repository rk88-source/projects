const form = document.getElementById("filter-form");
const dateFrom = document.getElementById("dateFrom");
const dateTo = document.getElementById("dateTo");
const departmentId = document.getElementById("departmentId");
const statusEl = document.getElementById("status");
const summarySection = document.getElementById("summary-section");
const summaryBody = document.getElementById("summary-body");
const resultsSection = document.getElementById("results-section");
const reportBody = document.getElementById("report-body");
const rowCount = document.getElementById("row-count");
const submitBtn = document.getElementById("submit-btn");
const exportBtn = document.getElementById("export-btn");

/** @type {Array<Record<string, unknown>>} */
let lastRows = [];

function getWeekRange(date, weekOffset) {
  const d = new Date(date);
  d.setDate(d.getDate() + weekOffset * 7);
  const day = d.getDay() || 7;
  const monday = new Date(d);
  monday.setDate(d.getDate() - day + 1);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: monday, to: sunday };
}

function getMonthRange(date, monthOffset) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + monthOffset);
  const start = new Date(d.getFullYear(), d.getMonth(), 1);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return { from: start, to: end };
}

const PRESETS = {
  "this-week": () => getWeekRange(new Date(), 0),
  "last-week": () => getWeekRange(new Date(), -1),
  "this-month": () => getMonthRange(new Date(), 0),
  "last-month": () => getMonthRange(new Date(), -1),
};

function applyPeriod(preset) {
  const fn = PRESETS[preset];
  if (!fn) return;
  const { from, to } = fn();
  dateFrom.value = formatDateInput(from);
  dateTo.value = formatDateInput(to);
}

function setDefaultDates() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  dateFrom.value = formatDateInput(start);
  dateTo.value = formatDateInput(end);
}

function formatDateInput(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function showStatus(text, type) {
  statusEl.hidden = false;
  statusEl.textContent = text;
  statusEl.className = `status ${type}`;
}

function hideStatus() {
  statusEl.hidden = true;
}

async function loadDepartments() {
  const res = await fetch("/api/departments");
  if (!res.ok) throw new Error("Не удалось загрузить отделы");
  const data = await res.json();
  for (const d of data.departments) {
    const opt = document.createElement("option");
    opt.value = String(d.id);
    opt.textContent = `${"\u00a0".repeat(d.depth * 2)}${d.name}`;
    departmentId.appendChild(opt);
  }
}

function formatHours(n) {
  return Number(n).toFixed(1);
}

function linkCell(href, text) {
  if (!href) return escapeHtml(text);
  return `<a class="task-link" href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
}

function renderSummary(summary) {
  summaryBody.replaceChildren();
  for (const s of summary) {
    const tr = document.createElement("tr");
    const plan =
      s.planHours == null
        ? '<td class="num empty">—</td>'
        : `<td class="num">${formatHours(s.planHours)}</td>`;
    tr.innerHTML = `
      <td>${linkCell(s.executorUrl, s.executorName)}</td>
      <td class="num">${formatHours(s.factPeriodHours)}</td>
      <td class="num">${formatHours(s.factTotalHours)}</td>
      ${plan}
    `;
    summaryBody.appendChild(tr);
  }
  summarySection.hidden = summary.length === 0;
}

function renderRows(rows) {
  reportBody.replaceChildren();
  for (const row of rows) {
    const tr = document.createElement("tr");
    const plan =
      row.planHours == null
        ? '<td class="num empty">—</td>'
        : `<td class="num">${formatHours(row.planHours)}</td>`;

    tr.innerHTML = `
      <td>${linkCell(row.taskUrl, row.taskTitle)}</td>
      <td>${linkCell(row.projectUrl, row.projectName)}</td>
      <td>${escapeHtml(row.statusName)}</td>
      <td>${linkCell(row.executorUrl, row.executorName)}</td>
      <td class="num">${formatHours(row.factPeriodHours)}</td>
      <td class="num">${formatHours(row.factTotalHours)}</td>
      ${plan}
    `;
    reportBody.appendChild(tr);
  }
  rowCount.textContent = `Строк: ${rows.length}`;
  resultsSection.hidden = rows.length === 0;
  exportBtn.disabled = rows.length === 0;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function exportCsv() {
  const headers = [
    "Название задачи",
    "Проект",
    "Статус",
    "Исполнитель",
    "Факт за период (ч)",
    "Факт всего (ч)",
    "План (ч)",
  ];
  const lines = [headers.join(";")];
  for (const r of lastRows) {
    lines.push(
      [
        r.taskTitle,
        r.projectName,
        r.statusName,
        r.executorName,
        formatHours(r.factPeriodHours),
        formatHours(r.factTotalHours),
        r.planHours == null ? "" : formatHours(r.planHours),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(";"),
    );
  }
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `task-labor-report_${dateFrom.value}_${dateTo.value}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  hideStatus();
  submitBtn.disabled = true;
  showStatus("Формирование отчёта… Это может занять до минуты.", "loading");

  try {
    const payload = {
      dateFrom: dateFrom.value,
      dateTo: dateTo.value,
      departmentId: departmentId.value ? Number(departmentId.value) : null,
    };

    const res = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Ошибка формирования отчёта");
    }

    lastRows = data.rows;
    renderSummary(data.summary);
    renderRows(lastRows);
    hideStatus();
    if (lastRows.length === 0) {
      showStatus("За выбранный период записей не найдено.", "loading");
    }
  } catch (err) {
    showStatus(err.message || "Ошибка", "error");
    resultsSection.hidden = true;
    exportBtn.disabled = true;
  } finally {
    submitBtn.disabled = false;
  }
});

exportBtn.addEventListener("click", exportCsv);

setDefaultDates();

document.querySelectorAll("[data-period]").forEach((btn) => {
  btn.addEventListener("click", () => applyPeriod(btn.dataset.period));
});

loadDepartments().catch(() => {
  showStatus("Не удалось загрузить список отделов", "error");
});
