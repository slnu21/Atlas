import type { HTMLAttributes, ReactNode } from 'react';

interface FilterBarProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

// 리스트 페이지의 필터/검색/세그먼트 컨트롤 줄. 디자인 A(v1.39)부터 상자(배경·테두리)를 두지 않는다 —
// 바로 아래 데이터 패널과 상자가 겹겹이 쌓여 보이던 문제. 컨트롤 자체의 테두리로 충분히 구분된다.
// 다중 행이 필요하면 className="flex-col items-stretch" 로 세로 스택하고 각 행을 자식 div 로.
export function FilterBar({ children, className = '', ...rest }: FilterBarProps) {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
