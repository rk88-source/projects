export interface VibeMeta {
  total?: number;
  limit?: number;
  offset?: number;
  hasMore?: boolean;
}

export interface VibeListResponse<T> {
  success: boolean;
  data: T[];
  meta?: VibeMeta;
}

export interface VibeSingleResponse<T> {
  success: boolean;
  data: T;
}

export interface TaskTimeEntry {
  id: string;
  taskId: string;
  userId: string;
  commentText?: string;
  seconds: string;
  minutes?: string;
  createdDate: string;
  dateStart?: string;
  dateStop?: string;
}

export interface Department {
  id: number;
  name: string;
  parentId?: number;
  sort?: number;
}

export interface UserBrief {
  id: number | string;
  name?: string;
  lastName?: string;
  departmentId?: number[];
}

export interface TaskGroup {
  id: string;
  name: string;
}

export interface TaskInfo {
  id: string;
  title: string;
  groupId?: string;
  stageId?: string;
  timeEstimate?: string;
  group?: TaskGroup;
  status?: string;
}

export interface ReportRow {
  taskId: string;
  taskTitle: string;
  taskUrl: string;
  projectName: string;
  projectUrl: string;
  statusName: string;
  executorId: string;
  executorName: string;
  executorUrl: string;
  factPeriodHours: number;
  factTotalHours: number;
  planHours: number | null;
}

export interface ReportRequest {
  dateFrom: string;
  dateTo: string;
  departmentId?: number | null;
}
