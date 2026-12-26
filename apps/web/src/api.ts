import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";

let token: string | null = null;
const KEY = "webos.dev-session";
try {
  token = sessionStorage.getItem(KEY); // development sign-in only (ADR-010)
} catch {
  /* storage may be blocked */
}
export const hasSession = () => token !== null;
export function setSession(t: string | null) {
  token = t;
  try {
    if (t) sessionStorage.setItem(KEY, t);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* the session then lasts until reload */
  }
}
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function call<T>(path: string, body?: object): Promise<T> {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => {
    throw new ApiFailure(0, "Không kết nối được máy chủ");
  });
  const data = (await r.json().catch(() => ({}))) as T & { message?: string };
  if (r.status === 401 && token) {
    setSession(null);
    location.reload();
  }
  if (!r.ok) throw new ApiFailure(r.status, data.message ?? `Lỗi HTTP ${r.status}`);
  return data;
}
export const useApi = <T>(path: string, o: Partial<UseQueryOptions<T>> = {}) =>
  useQuery<T>({ queryKey: [path], queryFn: () => call<T>(path), ...o });
export function useSend<B extends object, R = unknown>(path: string, done?: (r: R) => void) {
  const qc = useQueryClient();
  return useMutation<R, Error, B>({
    mutationFn: (b) => call<R>(path, b),
    onSuccess: async (r) => {
      await qc.invalidateQueries();
      done?.(r);
    },
  });
}
