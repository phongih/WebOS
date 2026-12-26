import type { Me } from "@webos/contracts";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import { hasSession, signOut, useApi } from "./api.js";
import { ROLE } from "./labels.js";
import { Audit } from "./pages/Audit.js";
import { Login } from "./pages/Login.js";
import { Members } from "./pages/Members.js";
import { Compare } from "./pages/Compare.js";
import { Project } from "./pages/Project.js";
import { Projects } from "./pages/Projects.js";
import { Snapshot } from "./pages/Snapshot.js";
import { Button, Card, Empty, Loading } from "./ui.js";

export const useMe = () => useApi<Me>("/v1/me", { staleTime: 60_000 });
export function App() {
  return hasSession() ? <Shell /> : <Login />;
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
            {me.data?.permissions.includes("member:write") && (
              <NavLink to="/members" className={link}>
                Thành viên
              </NavLink>
            )}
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
                {me.data.role ? ROLE[me.data.role] : "Chờ cấp vai trò"}
              </span>
              <button
                type="button"
                className="font-medium text-brand-ink underline-offset-2 hover:underline"
                onClick={() => void signOut()}
              >
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 py-6">
        {!me.data ? (
          <Loading of={me} />
        ) : me.data.role === null ? (
          <Card
            title="Chờ cấp vai trò"
            aside={<Button onClick={() => void me.refetch()}>Kiểm tra lại</Button>}
          >
            <p className="text-sm">
              Bạn đã đăng nhập vào {me.data.orgName}. Nhờ quản trị viên của tổ chức mở mục Thành
              viên và chọn vai trò cho “{me.data.displayName}”.
            </p>
          </Card>
        ) : (
          <Routes>
            <Route path="/" element={<Projects />} />
            <Route path="/projects/:id" element={<Project />} />
            <Route path="/snapshots/:id" element={<Snapshot />} />
            <Route path="/snapshots/:id/compare/:other" element={<Compare />} />
            <Route path="/members" element={<Members />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="*" element={<Empty>Không có trang này.</Empty>} />
          </Routes>
        )}
      </main>
    </div>
  );
}
