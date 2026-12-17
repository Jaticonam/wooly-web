import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Coordinator = {
  dirtyCount: number;
  active: string | null;
  report: (id: string, dirty: boolean) => void;
  acquire: (id: string) => boolean;
  release: (id: string) => void;
  hasPending: () => boolean;
  hasChanges: () => boolean;
};
const Context = createContext<Coordinator | null>(null);

/** Exclusión mutua de escrituras en un perfil; CORE conserva sus controles de concurrencia. */
export function ProfileEditorProvider({ children }: { children: ReactNode }) {
  const changes = useRef(new Set<string>());
  const owner = useRef<string | null>(null);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const report = useCallback((id: string, dirty: boolean) => {
    if (dirty) changes.current.add(id); else changes.current.delete(id);
    setDirtyCount(changes.current.size);
  }, []);
  const acquire = useCallback((id: string) => {
    if (owner.current !== null) return false;
    owner.current = id;
    setActive(id);
    return true;
  }, []);
  const release = useCallback((id: string) => {
    if (owner.current !== id) return;
    owner.current = null;
    setActive(null);
  }, []);
  const hasPending = useCallback(() => owner.current !== null, []);
  const hasChanges = useCallback(() => changes.current.size > 0, []);
  const value = useMemo(() => ({ dirtyCount, active, report, acquire, release, hasPending, hasChanges }),
    [dirtyCount, active, report, acquire, release, hasPending, hasChanges]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useProfileCoordinator() { return useContext(Context); }

export function useProfileEditor(dirty: boolean) {
  const id = useId();
  const context = useContext(Context);
  const report = context?.report;
  useLayoutEffect(() => { report?.(id, dirty); }, [report, id, dirty]);
  useLayoutEffect(() => () => { report?.(id, false); }, [report, id]);
  return {
    locked: context?.active != null && context.active !== id,
    acquire: () => context?.acquire(id) ?? true,
    release: () => context?.release(id),
  };
}
