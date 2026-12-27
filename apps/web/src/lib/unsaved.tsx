import { createContext, useContext, useEffect, useId } from "react";

// Unsaved changes inside a container (the job drawer). Forms report when what
// is typed differs from what is saved; the container asks before closing.
type Report = (key: string, unsaved: boolean) => void;
const UnsavedContext = createContext<Report>(() => {});

export const UnsavedChangesProvider = UnsavedContext.Provider;

// Call in a form with whether it holds changes not yet saved.
export function useReportUnsaved(unsaved: boolean) {
  const report = useContext(UnsavedContext);
  const key = useId();
  useEffect(() => {
    report(key, unsaved);
    return () => report(key, false);
  }, [report, key, unsaved]);
}
