import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { projectsApi } from '../api/projects';
import { useProjectStore } from '../store/useProjectStore';

/**
 * 현재 URL 의 `:projectId` 에 해당하는 프로젝트(스토어 기준). 없으면 null.
 * 프로젝트 스코프 페이지 헤더의 breadcrumb(= 프로젝트명)·유형(#6-5) 등 "지금 어느 프로젝트" 표시에 사용.
 * 스토어는 프로젝트 목록 화면에서만 채워져서, 새로 고침·딥링크로 바로 들어오면 비어 있었다(머리글 이름도 안 보였음).
 * 그 프로젝트가 스토어에 없으면 목록을 한 번 받아 채운다. 그래도 없으면(삭제된 id) 다시 부르지 않는다 — deps 가 그대로라서.
 */
export function useCurrentProject() {
  const { projectId } = useParams<{ projectId: string }>();
  const pid = projectId ? Number(projectId) : null;
  const project = useProjectStore((s) => s.projects.find((p) => p.id === pid) ?? null);
  const missing = pid !== null && project === null;
  useEffect(() => {
    if (!missing) return;
    projectsApi.getAll().then((list) => useProjectStore.getState().setProjects(list)).catch(() => {});
  }, [missing, pid]);
  return project;
}
