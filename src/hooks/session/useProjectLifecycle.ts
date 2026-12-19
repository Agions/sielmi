import { useEffect, useRef } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isTauri, projectIpc, type Project, type ProjectRecord } from "@sielmi/ipc";
import { deriveStandardTimeline, useWorkshopStore } from "@sielmi/core";
import { showActionableError } from "../../utils/toast";

const AUTO_SAVE_DEBOUNCE_MS = 800;

// 模块级初始化互斥锁：防止 React StrictMode 双挂载或快速重渲染时重复创建空白工程
let inflightInitProject: Promise<ProjectRecord | null> | null = null;

interface UseProjectLifecycleArgs {
  qc: QueryClient;
  currentProject: ProjectRecord | null;
  hydratedProjectId: string | null;
  setCurrentRecord: (path: string, project: Project) => void;
  hydrateFromProject: (project: Project | null) => void;
}

export function useProjectLifecycle({
  qc,
  currentProject,
  hydratedProjectId,
  setCurrentRecord,
  hydrateFromProject,
}: UseProjectLifecycleArgs) {
  useEffect(() => {
    if (currentProject) return;
    let mounted = true;

    const loadOrCreate = async (): Promise<ProjectRecord | null> => {
      const recents = await projectIpc.listRecent();
      if (recents && recents.length > 0 && recents[0]) {
        try {
          return await projectIpc.load(recents[0]);
        } catch {
          // 最近工程文件损坏或已移走时回退创建空白工程
        }
      }
      return await projectIpc.createBlank();
    };

    if (!inflightInitProject) {
      inflightInitProject = loadOrCreate().finally(() => {
        inflightInitProject = null;
      });
    }

    void inflightInitProject
      .then((rec) => {
        if (!mounted || !rec) return;
        qc.setQueryData(["current-project"], rec);
        setCurrentRecord(rec.path, rec.project);
        hydrateFromProject(rec.project);
      })
      .catch((err) => {
        if (!mounted) return;
        if (isTauri()) {
          showActionableError("初始化创作工程失败，请重试", err);
        }
      });

    return () => {
      mounted = false;
    };
  }, [currentProject, qc, setCurrentRecord, hydrateFromProject]);

  useEffect(() => {
    const proj = currentProject?.project;
    if (!proj) return;
    if (hydratedProjectId !== proj.id) {
      hydrateFromProject(proj);
    }
  }, [currentProject?.project, hydratedProjectId, hydrateFromProject]);

  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;

  useEffect(() => {
    const rec = currentProject;
    if (!rec?.path || !rec.project || hydratedProjectId !== rec.project.id) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    const scheduleSaveIfDirty = () => {
      const latestRec = currentProjectRef.current;
      if (!latestRec?.path || !latestRec.project) return;
      const ws = useWorkshopStore.getState();
      if (ws.hydratedProjectId !== latestRec.project.id) return;

      const workshopPersisted = ws.toWorkshopPersistedState();
      const fullSig = `${latestRec.project.id}::${JSON.stringify(workshopPersisted)}`;
      if (ws.lastSavedSignature === fullSig) {
        return;
      }

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const activeRec = currentProjectRef.current;
        if (!activeRec?.path || !activeRec.project) return;
        const latestWs = useWorkshopStore.getState();
        if (latestWs.hydratedProjectId !== activeRec.project.id) return;
        const latestPersisted = latestWs.toWorkshopPersistedState();
        const latestSig = `${activeRec.project.id}::${JSON.stringify(latestPersisted)}`;
        if (latestWs.lastSavedSignature === latestSig) return;

        const cutsSecs = latestWs.sceneCuts
          .map((sc) => sc.cutSec)
          .filter((n): n is number => typeof n === "number");
        const activeMedia = activeRec.project.media_files?.[0];
        const vidDur = activeMedia?.duration_seconds ?? 60.0;
        const stdTimeline = deriveStandardTimeline({
          videoPath: activeMedia?.path,
          videoDuration: vidDur,
          sceneCuts: cutsSecs,
          voicePath: latestWs.voiceAudioPath,
          voiceDuration: latestWs.voiceDuration,
          subtitles: latestWs.subtitleSegments,
          bgmPath: latestWs.bgmPath,
          ambientPath: latestWs.ambientPath,
        });

        const nextProject: Project = {
          ...activeRec.project,
          timeline:
            stdTimeline.tracks.some((t) => t.clips.length > 0)
              ? stdTimeline
              : activeRec.project.timeline,
          settings: {
            ...activeRec.project.settings,
            workshop: latestPersisted,
          },
        };

        setCurrentRecord(activeRec.path, nextProject);
        qc.setQueryData(["current-project"], {
          path: activeRec.path,
          project: nextProject,
        });
        void projectIpc
          .save(activeRec.path, nextProject)
          .then(() => {
            useWorkshopStore.getState().setLastSavedSignature(latestSig);
          })
          .catch((err) => {
            toast.error("自动保存工程失败，请检查磁盘权限或手动保存", {
              description: err instanceof Error ? err.message : String(err),
            });
          });
      }, AUTO_SAVE_DEBOUNCE_MS);
    };

    scheduleSaveIfDirty();
    const unsubscribe = useWorkshopStore.subscribe(scheduleSaveIfDirty);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [
    currentProject?.path,
    currentProject?.project?.id,
    hydratedProjectId,
    setCurrentRecord,
    qc,
  ]);
}
