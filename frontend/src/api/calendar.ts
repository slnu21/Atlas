import { api } from './client';
import type { HolidayDate, ImportIcsResult, WorkCalendarDay, WorkCalendarImpact, WorkCalendarSettings, WorkCalendarYear } from '../types';

// 근무 달력(5-3) — 앱 전체 하나.
export const calendarApi = {
  settings: () => api.get<WorkCalendarSettings>('/calendar/settings'),
  updateSettings: (data: Partial<Pick<WorkCalendarSettings, 'holidays' | 'country'>>) =>
    api.put<WorkCalendarSettings>('/calendar/settings', data),
  year: (year: number) => api.get<WorkCalendarYear>(`/calendar/year/${year}`),
  // 실제로 쓰이는 쉬는 평일 — 반영이 꺼져 있으면 빈 배열.
  holidays: () => api.get<HolidayDate[]>('/calendar/holidays'),
  impact: () => api.get<WorkCalendarImpact>('/calendar/impact'),
  add: (date: string, name: string) => api.post<WorkCalendarDay>('/calendar/days', { date, name }),
  remove: (id: number) => api.delete(`/calendar/days/${id}`),
  setWorkday: (date: string, workday: boolean) => api.put<void>('/calendar/workday', { date, workday }),
  importIcs: (content: string) => api.post<ImportIcsResult>('/calendar/import-ics', { content }),
};
