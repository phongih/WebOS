import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";

interface Session {
  token: string;
  orgId: string;
}
let session: Session | null = null;
const KEY = "webos.session";
try {
  // This tab only: closing it ends the session here, signing out ends it in IIOS (ADR-010).
  session = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Session | null;
} catch {
  /* storage may be blocked */
}
export const hasSession = () => session !== null;
export function setSession(s: Session | null) {
  session = s;
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify({ token: s.token, orgId: s.orgId }));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* the session then lasts until reload */
  }
}
export async function signOut() {
  await call("/v1/auth/sign-out", {}).catch(() => undefined); // leaving works even when the server does not
  setSession(null);
  location.assign("/");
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
      ...(session
        ? { authorization: `Bearer ${session.token}`, "x-webos-org": session.orgId }
        : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => {
    throw new ApiFailure(0, "Không kết nối được máy chủ");
  });
  const data = (await r.json().catch(() => ({}))) as T & { message?: string };
  if (r.status === 401 && session) {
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
