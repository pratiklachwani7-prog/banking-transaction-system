import { useCallback, useEffect, useState } from "react";
import { api } from "./lib/api";
export function useResource<T>(path: string | null) {
  const [value, setValue] = useState<T | null>(null),
    [loading, setLoading] = useState(!!path),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (!path) {
      setValue(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setValue(null);
    setLoading(true);
    setError("");
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setValue(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Request failed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, version]);
  return { value, loading, error, reload };
}
