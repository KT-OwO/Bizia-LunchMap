import { useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string, public fieldErrors?: Record<string, string>) {
    super(message);
  }
}

export async function apiFetch(path: string, options?: RequestInit) {
  const response = await fetch(path, options);
  if (response.ok) return response;
  const error: { message?: string; fieldErrors?: Record<string, string> } = await response.json().catch(() => ({}));
  throw new ApiError(response.status, error.message ?? "情報を読み込めませんでした。もう一度お試しください。", error.fieldErrors);
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  return (await apiFetch(path, options)).json() as Promise<T>;
}

export function jsonOptions(method: "POST" | "PATCH", data: unknown, token?: string): RequestInit {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return { method, headers, body: JSON.stringify(data) };
}

type RequestState<T> = { key: string; data?: T; error?: Error };

export function useApi<T>(path: string | null, { token, delay = 0 }: { token?: string; delay?: number } = {}) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<RequestState<T>>();
  const key = JSON.stringify([path, token]);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const fetchData = () => {
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      api<T>(path, { headers, signal: controller.signal }).then((data) => {
        if (!controller.signal.aborted) setState({ key, data });
      }).catch((error: Error) => {
        if (!controller.signal.aborted) setState({ key, error });
      });
    };
    const timer = delay > 0 ? window.setTimeout(fetchData, delay) : undefined;
    if (timer === undefined) fetchData();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [path, token, delay, key, revision]);
  const current = state?.key === key ? state : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current), reload: () => setRevision((value) => value + 1) };
}
