import { afterEach, describe, expect, it } from 'vitest';
import { holidayName, holidaysBetween, isHoliday, setHolidays } from './workCalendar';
import { businessDaysInclusive, wbsWeightOf } from './wbsWeight';
import { businessDays } from './xlsx/wbsSheet';

describe('근무 달력 — 프론트 영업일', () => {
  afterEach(() => setHolidays([]));
  const chuseok = [
    { date: '2027-09-14T00:00:00', name: '추석 연휴' },
    { date: '2027-09-15T00:00:00', name: '추석' },
    { date: '2027-09-16T00:00:00', name: '추석 연휴' },
  ];

  it('공휴일이 없으면 지금처럼 월~금', () => {
    expect(businessDaysInclusive('2027-09-13', '2027-09-24')).toBe(10);
    expect(holidaysBetween('2027-09-01', '2027-09-30')).toBe(0);
  });
  it('공휴일을 빼고 센다 — 가중치·엑셀 같은 값', () => {
    setHolidays(chuseok);
    expect(isHoliday('2027-09-15')).toBe(true);
    expect(holidayName('2027-09-14')).toBe('추석 연휴');
    expect(holidaysBetween('2027-09-15', '2027-09-30')).toBe(2);
    expect(businessDaysInclusive('2027-09-13', '2027-09-24')).toBe(7);
    expect(businessDays('2027-09-24', '2027-09-13')).toBe(7);
    expect(wbsWeightOf({ estimateHours: undefined, startDate: '2027-09-13', endDate: '2027-09-24' })).toBe(7);
    expect(wbsWeightOf({ estimateHours: undefined, startDate: '2027-09-14', endDate: '2027-09-16' })).toBe(1); // 최소 1
  });
});
