import { create } from 'zustand';
import { calendarApi } from '../api/calendar';
import { setHolidays } from '../utils/workCalendar';
import type { HolidayDate, WorkCalendarSettings } from '../types';

// 근무 달력(5-3) 전역 상태 — 앱 시작 때 한 번, 설정을 바꾸면 reload(). 간트 음영은 holidays 를 구독한다.
interface WorkCalendarState {
  settings: WorkCalendarSettings | null;
  holidays: HolidayDate[];
  version: number; // 다시 받을 때마다 +1 — 계산 결과를 메모하는 곳의 의존성용
  reload: () => Promise<void>;
}

export const useWorkCalendarStore = create<WorkCalendarState>((set) => ({
  settings: null,
  holidays: [],
  version: 0,
  reload: async () => {
    try {
      const [settings, holidays] = await Promise.all([calendarApi.settings(), calendarApi.holidays()]);
      setHolidays(holidays);
      set((s) => ({ settings, holidays, version: s.version + 1 }));
    } catch {
      /* 구버전 서버 — 토·일만 */
    }
  },
}));
