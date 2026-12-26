import type { Persona, SignInOptions, SignInResult } from "@webos/contracts";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { call, setSession, useApi } from "../api.js";
import { Button, Card, Failure, Field, inputClass, Loading } from "../ui.js";

interface Gsi {
  initialize(o: { client_id: string; callback: (r: { credential?: string }) => void }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: Gsi } };
  }
}
let loading: Promise<Gsi> | null = null;
const loadGoogle = () =>
  (loading ??= new Promise<Gsi>((ok, no) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () =>
      window.google?.accounts?.id ? ok(window.google.accounts.id) : no(new Error());
    s.onerror = () => no(new Error());
    document.head.append(s);
  }).catch(() => {
    loading = null;
    throw new Error(
      "Không tải được nút đăng nhập Google. Kiểm tra mạng hoặc tiện ích chặn quảng cáo.",
    );
  }));

type Again = (orgId: string) => Promise<SignInResult>;
export function Login() {
  const options = useApi<SignInOptions>("/v1/auth/options");
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<{
    orgs: { orgId: string; orgName: string }[];
    again: (ticket?: string) => Again;
    ticket?: string;
  } | null>(null);

  /** Runs one sign-in step; `again` repeats it for the organization the person picks. */
  const enter = useCallback(
    async (step: () => Promise<SignInResult>, again: (ticket?: string) => Again) => {
      setBusy(true);
      setError(null);
      try {
        const r = await step();
        if ("choose" in r)
          setChoice({ orgs: r.choose, again, ...(r.ticket ? { ticket: r.ticket } : {}) });
        else {
          setSession(r);
          location.assign("/");
          return;
        }
      } catch (e) {
        setError(e as Error);
        setChoice(null);
      }
      setBusy(false);
    },
    [],
  );
  const o = options.data;
  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-5 p-6">
      <div className="flex items-center gap-3">
        <img src="/icon.svg" alt="" className="h-12 w-12" />
        <div>
          <h1 className="font-brand text-3xl font-semibold">WebOS</h1>
          <p className="text-muted">Hiểu website hiện tại trước khi chuyển đổi</p>
        </div>
      </div>
      <Loading of={options} />
      {choice ? (
        <Card
          title="Chọn tổ chức"
          aside={
            <Button kind="quiet" onClick={() => setChoice(null)}>
              Quay lại
            </Button>
          }
        >
          <div className="grid gap-2">
            {choice.orgs.map((x) => (
              <Button
                key={x.orgId}
                kind="quiet"
                disabled={busy}
                onClick={() => void enter(() => choice.again(choice.ticket)(x.orgId), choice.again)}
              >
                {x.orgName}
              </Button>
            ))}
          </div>
        </Card>
      ) : (
        o && (
          <Card title={o.mode === "development" ? "Chọn tài khoản thử" : "Đăng nhập"}>
            {o.mode === "development" ? (
              <People enter={enter} busy={busy} />
            ) : (
              <div className="space-y-5">
                {o.googleClientId && <Google clientId={o.googleClientId} enter={enter} />}
                {o.googleClientId && o.emailCode && (
                  <p className="border-t border-border pt-4 text-sm text-muted">
                    Hoặc nhận mã qua e-mail
                  </p>
                )}
                {o.emailCode && <EmailCode enter={enter} busy={busy} />}
                <p className="text-xs text-muted">
                  Chỉ tài khoản đã được tổ chức mời mới vào được.
                </p>
              </div>
            )}
          </Card>
        )
      )}
      <Failure error={error} />
    </main>
  );
}
type Enter = (
  step: () => Promise<SignInResult>,
  again: (ticket?: string) => Again,
) => Promise<void>;

function Google({ clientId, enter }: { clientId: string; enter: Enter }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let gone = false;
    loadGoogle().then((g) => {
      if (gone || !box.current) return;
      g.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          if (!credential) return;
          const again: Again = (orgId) => call("/v1/auth/google", { idToken: credential, orgId });
          void enter(
            () => call("/v1/auth/google", { idToken: credential }),
            () => again,
          );
        },
      });
      g.renderButton(box.current, {
        theme: "outline",
        size: "large",
        text: "signin_with",
        locale: "vi",
        width: 280,
      });
    }, setError);
    return () => {
      gone = true;
    };
  }, [clientId, enter]);
  return error ? <Failure error={error} /> : <div ref={box} className="min-h-11" />;
}
function EmailCode({ enter, busy }: { enter: Enter; busy: boolean }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [sending, setSending] = useState(false);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    await call("/v1/auth/email/start", { email }).then(() => setSent(true), setError);
    setSending(false);
  };
  const verify = (e: FormEvent) => {
    e.preventDefault();
    void enter(
      () => call("/v1/auth/email/verify", { email, code }),
      (ticket) => (orgId) => call("/v1/auth/email/verify", { ticket, orgId }),
    );
  };
  return sent ? (
    <form onSubmit={verify} className="space-y-3">
      <Field
        label="Mã 6 số"
        hint={`Nếu ${email} đã được mời, mã sẽ tới trong ít phút và có hiệu lực 10 phút.`}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          autoFocus
          className={inputClass}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || code.length !== 6}>
          Đăng nhập
        </Button>
        <Button kind="quiet" onClick={() => (setSent(false), setCode(""))}>
          Đổi e-mail
        </Button>
      </div>
    </form>
  ) : (
    <form onSubmit={(e) => void start(e)} className="space-y-3">
      <Field label="E-mail">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
          className={inputClass}
        />
      </Field>
      <Button type="submit" disabled={sending}>
        Gửi mã
      </Button>
      <Failure error={error} />
    </form>
  );
}
function People({ enter, busy }: { enter: Enter; busy: boolean }) {
  const people = useApi<Persona[]>("/v1/dev/personas");
  const orgs = [...new Set(people.data?.map((p) => p.orgName))];
  const go = (p: Persona) =>
    call<SignInResult>("/v1/dev/login", { orgId: p.orgId, principalId: p.principalId });
  return (
    <>
      <p className="mb-4 text-sm text-muted">
        Bản phát triển, dữ liệu giả. Đây không phải đăng nhập thật.
      </p>
      <Loading of={people} />
      {orgs.map((org) => (
        <div key={org} className="mt-3">
          <h3 className="mb-2 text-sm font-semibold">{org}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {people
              .data!.filter((p) => p.orgName === org)
              .map((p) => (
                <button
                  key={p.principalId}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void enter(
                      () => go(p),
                      () => () => go(p),
                    )
                  }
                  className="rounded-w border border-border bg-surface px-3 py-2.5 text-left text-sm font-medium hover:bg-surface-2"
                >
                  {p.displayName}
                </button>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}
