const express = require('express');
const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTML шаблон отчета
function generateReportHTML(filters, reportData) {
    const { periodStart, periodEnd, departmentId } = filters;
    
    let html = `
<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Отчет по трудозатратам</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; background: #f5f5f5; }
        .container { max-width: 1400px; margin: 0 auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
        h1 { color: #333; border-bottom: 2px solid #007bff; padding-bottom: 10px; }
        .filters { background: #f8f9fa; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
        .filter-group { margin-bottom: 15px; }
        .filter-group label { display: block; margin-bottom: 5px; font-weight: bold; }
        .filter-group input, .filter-group select { padding: 8px; border: 1px solid #ddd; border-radius: 4px; width: 200px; }
        button { background: #007bff; color: white; padding: 10px 20px; border: none; border-radius: 4px; cursor: pointer; }
        button:hover { background: #0056b3; }
        table { width: 100%; border-collapse: collapse; margin-top: 20px; }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background: #007bff; color: white; }
        tr:nth-child(even) { background: #f8f9fa; }
        tr:hover { background: #e9ecef; }
        a { color: #007bff; text-decoration: none; }
        a:hover { text-decoration: underline; }
        .error { color: red; padding: 10px; background: #ffe6e6; border-radius: 4px; }
        .loading { text-align: center; padding: 40px; color: #666; }
        .no-data { text-align: center; padding: 40px; color: #666; font-style: italic; }
    </style>
</head>
<body>
    <div class="container">
        <h1>📊 Отчет по трудозатратам на задачи</h1>
        
        <form class="filters" method="GET" action="/">
            <div class="filter-group">
                <label for="periodStart">Начало периода:</label>
                <input type="date" id="periodStart" name="periodStart" value="${periodStart || ''}" required>
            </div>
            <div class="filter-group">
                <label for="periodEnd">Конец периода:</label>
                <input type="date" id="periodEnd" name="periodEnd" value="${periodEnd || ''}" required>
            </div>
            <div class="filter-group">
                <label for="departmentId">Отдел:</label>
                <select id="departmentId" name="departmentId">
                    <option value="">Все отделы</option>
                    ${generateDepartmentOptions(departments, departmentId)}
                </select>
            </div>
            <button type="submit">Сформировать отчет</button>
        </form>
    `;
    
    if (reportData.error) {
        html += `<div class="error">❌ Ошибка: ${reportData.error}</div>`;
    } else if (reportData.rows && reportData.rows.length > 0) {
        html += `
        <table>
            <thead>
                <tr>
                    <th>Название задачи</th>
                    <th>Проект</th>
                    <th>Стадия</th>
                    <th>Исполнитель</th>
                    <th>Факт за период (час)</th>
                    <th>Факт всего (час)</th>
                    <th>План (час)</th>
                </tr>
            </thead>
            <tbody>
        `;
        
        reportData.rows.forEach(row => {
            html += `
                <tr>
                    <td><a href="${row.taskUrl}" target="_blank">${escapeHtml(row.taskTitle)}</a></td>
                    <td>${escapeHtml(row.project || '-')}</td>
                    <td>${escapeHtml(row.stage || '-')}</td>
                    <td>${escapeHtml(row.executor || '-')}</td>
                    <td>${row.factPeriod}</td>
                    <td>${row.factTotal}</td>
                    <td>${row.plan}</td>
                </tr>
            `;
        });
        
        html += `
            </tbody>
        </table>
        <p style="margin-top: 20px; color: #666;">Всего записей: ${reportData.rows.length}</p>
        `;
    } else if (periodStart && periodEnd) {
        html += `<div class="no-data">Нет данных для выбранных параметров</div>`;
    }
    
    html += `
    </div>
</body>
</html>
    `;
    
    return html;
}

function generateDepartmentOptions(depts, selectedId) {
    if (!depts || depts.length === 0) return '';
    return depts.map(d => 
        `<option value="${d.id}" ${d.id === selectedId ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
    ).join('');
}

function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Глобальные переменные для кэширования
let departments = [];
let tasksCache = null;
let timeEntriesCache = null;
let usersCache = null;

// Главная страница с формой и отчетом
app.get('/', async (req, res) => {
    const { periodStart, periodEnd, departmentId } = req.query;
    
    // Если нет параметров - показываем только форму
    if (!periodStart || !periodEnd) {
        // Загружаем отделы для селекта
        try {
            departments = await fetchDepartments();
        } catch (e) {
            console.error('Error fetching departments:', e);
        }
        
        res.send(generateReportHTML({}, { rows: [] }));
        return;
    }
    
    try {
        // Загружаем все необходимые данные
        if (!departments.length) {
            departments = await fetchDepartments();
        }
        
        const reportData = await generateReport(periodStart, periodEnd, departmentId);
        
        res.send(generateReportHTML({ periodStart, periodEnd, departmentId }, reportData));
    } catch (error) {
        console.error('Error generating report:', error);
        res.send(generateReportHTML(
            { periodStart, periodEnd, departmentId },
            { error: error.message }
        ));
    }
});

// API endpoint для получения данных отчета в JSON
app.get('/api/report', async (req, res) => {
    const { periodStart, periodEnd, departmentId } = req.query;
    
    if (!periodStart || !periodEnd) {
        res.json({ error: 'Необходимо указать periodStart и periodEnd' });
        return;
    }
    
    try {
        const reportData = await generateReport(periodStart, periodEnd, departmentId);
        res.json(reportData);
    } catch (error) {
        console.error('Error generating report:', error);
        res.status(500).json({ error: error.message });
    }
});

// Функция загрузки отделов
async function fetchDepartments() {
    const response = await fetch('https://vibecode.bitrix24.tech/v1/humanresources/nodes?type=DEPARTMENT', {
        headers: { 'X-Api-Key': VIBE_API_KEY }
    });
    const data = await response.json();
    if (!data.success) throw new Error(data.error?.message || 'Ошибка загрузки отделов');
    return data.data || [];
}

// Функция загрузки сотрудников отдела
async function fetchDepartmentEmployees(departmentId) {
    if (!departmentId) return [];
    
    const response = await fetch(`https://vibecode.bitrix24.tech/v1/humanresources/nodes/${departmentId}/employees`, {
        headers: { 'X-Api-Key': VIBE_API_KEY }
    });
    const data = await response.json();
    if (!data.success) return [];
    return data.data || [];
}

// Функция загрузки всех пользователей
async function fetchUsers() {
    const response = await fetch('https://vibecode.bitrix24.tech/v1/users?limit=5000', {
        headers: { 'X-Api-Key': VIBE_API_KEY }
    });
    const data = await response.json();
    if (!data.success) throw new Error(data.error?.message || 'Ошибка загрузки пользователей');
    return data.data || [];
}

// Функция загрузки задач
async function fetchTasks() {
    const response = await fetch('https://vibecode.bitrix24.tech/v1/tasks?limit=5000', {
        headers: { 'X-Api-Key': VIBE_API_KEY }
    });
    const data = await response.json();
    if (!data.success) throw new Error(data.error?.message || 'Ошибка загрузки задач');
    return data.data || [];
}

// Функция загрузки записей о времени для задачи
async function fetchTaskTimeEntries(taskId) {
    const response = await fetch(`https://vibecode.bitrix24.tech/v1/tasks/${taskId}/time`, {
        headers: { 'X-Api-Key': VIBE_API_KEY }
    });
    const data = await response.json();
    if (!data.success) return [];
    return data.data || [];
}

// Основная функция генерации отчета
async function generateReport(periodStart, periodEnd, departmentId) {
    const startDate = new Date(periodStart);
    startDate.setHours(0, 0, 0, 0);
    
    const endDate = new Date(periodEnd);
    endDate.setHours(23, 59, 59, 999);
    
    // Получаем список сотрудников отдела (если указан)
    let departmentUserIds = [];
    if (departmentId) {
        const employees = await fetchDepartmentEmployees(departmentId);
        departmentUserIds = employees.map(e => String(e.id));
        
        // Также нужно получить сотрудников подразделений входящих в отдел
        // Для простоты берем только прямых сотрудников
    }
    
    // Загружаем пользователей для маппинга ID -> имя
    const users = await fetchUsers();
    const userMap = {};
    users.forEach(u => {
        userMap[String(u.id)] = u;
    });
    
    // Загружаем все задачи
    const tasks = await fetchTasks();
    
    // Словарь для агрегации данных по задачам и исполнителям
    const reportMap = new Map();
    
    // Проходим по всем задачам
    for (const task of tasks) {
        // Загружаем записи о времени для задачи
        const timeEntries = await fetchTaskTimeEntries(task.id);
        
        if (!timeEntries || timeEntries.length === 0) continue;
        
        // Фильтруем записи по периоду и отделу
        for (const entry of timeEntries) {
            // Используем dateCreated или date для получения даты записи
            const entryDateStr = entry.dateCreated || entry.date;
            if (!entryDateStr) continue;
            
            const entryDate = new Date(entryDateStr);
            
            // Проверка периода: дата должна быть >= startDate и <= endDate (включая конец дня)
            if (entryDate < startDate || entryDate > endDate) continue;
            
            // Проверка отдела
            const authorId = String(entry.createdBy || entry.authorId);
            if (departmentId && departmentUserIds.length > 0 && !departmentUserIds.includes(authorId)) {
                continue;
            }
            
            // Создаем ключ для группировки: задача + исполнитель
            const key = `${task.id}_${authorId}`;
            
            if (!reportMap.has(key)) {
                // Получаем информацию об исполнителе
                const executor = userMap[authorId];
                
                // Формируем URL задачи
                const taskUrl = `https://ite.bitrix24.ru/company/personal/user/${authorId}/tasks/task/${task.id}/`;
                
                reportMap.set(key, {
                    taskId: task.id,
                    taskTitle: task.title,
                    taskUrl: taskUrl,
                    project: task.uf_cproj || (task.project && task.project.title) || '-',
                    stage: getStageName(task.status),
                    executor: executor ? `${executor.lastName} ${executor.firstName}` : `ID: ${authorId}`,
                    factPeriodSeconds: 0,
                    factTotalSeconds: 0,
                    planSeconds: task.planDuration || 0
                });
            }
            
            // Добавляем время за период
            const record = reportMap.get(key);
            record.factPeriodSeconds += (entry.seconds || 0);
        }
        
        // Теперь считаем факт всего (без ограничения по периоду)
        for (const entry of timeEntries) {
            const authorId = String(entry.createdBy || entry.authorId);
            const key = `${task.id}_${authorId}`;
            
            // Проверка отдела для факта всего
            if (departmentId && departmentUserIds.length > 0 && !departmentUserIds.includes(authorId)) {
                continue;
            }
            
            if (reportMap.has(key)) {
                reportMap.get(key).factTotalSeconds += (entry.seconds || 0);
            }
        }
    }
    
    // Преобразуем в массив строк отчета
    const rows = Array.from(reportMap.values()).map(record => ({
        taskTitle: record.taskTitle,
        taskUrl: record.taskUrl,
        project: record.project,
        stage: record.stage,
        executor: record.executor,
        factPeriod: (record.factPeriodSeconds / 3600).toFixed(1),
        factTotal: (record.factTotalSeconds / 3600).toFixed(1),
        plan: (record.planSeconds / 3600).toFixed(1)
    }));
    
    return { rows, filters: { periodStart, periodEnd, departmentId } };
}

// Функция для получения названия стадии
function getStageName(statusCode) {
    const stages = {
        '1': 'Новая',
        '2': 'В работе',
        '3': 'Ожидает контроля',
        '4': 'Выполнена',
        '5': 'Отложена',
        '6': 'Отменена',
        '7': 'Завершена'
    };
    return stages[String(statusCode)] || `Статус ${statusCode}`;
}

// Конфигурация
const VIBE_API_KEY = process.env.VIBE_API_KEY || 'vibe_api_p528e6PRzuqQsOdqfFSHulZie5wPLJfw_884df9';

app.listen(PORT, () => {
    console.log(`Сервер запущен на порту ${PORT}`);
    console.log(`Отчет доступен по адресу: http://localhost:${PORT}`);
});
