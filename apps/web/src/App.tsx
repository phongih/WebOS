import type { Me, Persona } from "@webos/contracts";
import { useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import { call, hasSession, setSession, useApi } from "./api.js";
import { ROLE } from "./labels.js";
import { Audit } from "./pages/Audit.js";
import { Compare } from "./pages/Compare.js";
import { Project } from "./pages/Project.js";
import { Projects } from "./pages/Projects.js";
import { Snapshot } from "./pages/Snapshot.js";
import { Card, Empty, Failure, Loading } from "./ui.js";

export const useMe = () => useApi<Me>("/v1/me", { staleTime: 60_000 });
export function App() {
  return hasSession() ? <Shell /> : <Login />;
}
function Login() {
  const people = useApi<Persona[]>("/v1/dev/personas");
  const [error, setError] = useState<Error | null>(null);
  const orgs = [...new Set(people.data?.map((p) => p.orgName))];
  const enter = (p: Persona) =>
    call<{ token: string }>("/v1/dev/login", { orgId: p.orgId, principalId: p.principalId }).then(
      (r) => {
        setSession(r.token);
        location.assign("/");
      },
      setError,
    );
  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-5 p-6">
      <div className="flex items-center gap-3">
        <img src="/icon.svg" alt="" className="h-12 w-12" />
        <div>
          <h1 className="font-brand text-3xl font-semibold">WebOS</h1>
          <p className="text-muted">Hiểu website hiện tại trước khi chuyển đổi</p>
        </div>
      </div>
      <Card title="Chọn tài khoản thử">
        <p className="mb-4 text-sm text-muted">
          Bản phát triển B0, dữ liệu giả. Chưa có đăng nhập thật.
        </p>
        <Loading of={people} />
        <Failure error={error} />
        {orgs.map((o) => (
          <div key={o} className="mt-3">
            <h3 className="mb-2 text-sm font-semibold">{o}</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {people
                .data!.filter((p) => p.orgName === o)
                .map((p) => (
                  <button
                    key={p.principalId}
                    type="button"
                    onClick={() => void enter(p)}
                    className="rounded-w border border-border bg-surface px-3 py-2.5 text-left text-sm hover:bg-surface-2"
                  >
                    <span className="font-medium">{p.displayName}</span>
                  </button>
                ))}
            </div>
          </div>
        ))}
      </Card>
    </main>
  );
}
function Shell() {
  const me = useMe();
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-w px-2 py-2 text-sm sm:px-3 font-medium ${isActive ? "bg-brand-weak text-brand-ink" : "text-muted hover:text-fg"}`;
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center gap-x-2 px-4 sm:gap-x-4 py-2.5">
          <Link to="/" className="flex items-center gap-2 font-brand text-lg font-semibold">
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            WebOS
          </Link>
          <nav aria-label="Chính" className="flex gap-1">
            <NavLink to="/" end className={link}>
              Website
            </NavLink>
            {me.data?.permissions.includes("audit:read") && (
              <NavLink to="/audit" className={link}>
                Nhật ký
              </NavLink>
            )}
          </nav>
          {me.data && (
            <div className="ml-auto flex items-center gap-3 whitespace-nowrap text-sm">
              <span className="hidden text-muted sm:inline">
                {me.data.orgName} · {me.data.displayName.replace(/ \(.*/, "")} ·{" "}
                {ROLE[me.data.role]}
              </span>
              <button
                type="button"
                className="font-medium text-brand-ink underline-offset-2 hover:underline"
                onClick={() => (setSession(null), location.assign("/"))}
              >
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 py-6">
        <Routes>
          <Route path="/" element={<Projects />} />
          <Route path="/projects/:id" element={<Project />} />
          <Route path="/snapshots/:id" element={<Snapshot />} />
          <Route path="/snapshots/:id/compare/:other" element={<Compare />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Empty>Không có trang này.</Empty>} />
        </Routes>
      </main>
    </div>
  );
}
