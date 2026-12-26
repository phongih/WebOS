import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { COLLECTIONS, DOMAINS, LAYERS } from "@webos/ir";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/App.js";
import { COLLECTION, DOMAIN, LAYER } from "../src/labels.js";

afterEach(() => (cleanup(), vi.unstubAllGlobals()));
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );

it("every domain, collection and layer of the IR has a name in the interface", () => {
  for (const d of DOMAINS) {
    expect(DOMAIN[d]).toBeTruthy();
    for (const c of COLLECTIONS[d]) expect([c, COLLECTION[c]]).not.toContain(undefined);
  }
  for (const l of LAYERS) expect(LAYER[l]).toBeTruthy();
});
const answer = (routes: Record<string, unknown>) =>
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(JSON.stringify(routes[url] ?? {}), { status: url in routes ? 200 : 404 }),
  );
it("development: offers the seeded people and says it is not a real sign-in", async () => {
  answer({
    "/v1/auth/options": { mode: "development" },
    "/v1/dev/personas": [
      {
        orgId: "o",
        orgName: "Xưởng",
        principalId: "an",
        displayName: "An (quản trị)",
        role: "admin",
      },
    ],
  });
  show();
  expect(await screen.findByRole("button", { name: "An (quản trị)" })).toBeTruthy();
  expect(screen.getByText(/không phải đăng nhập thật/)).toBeTruthy();
});
it("IIOS: an e-mail code in two steps, and never the seeded people", async () => {
  answer({
    "/v1/auth/options": { mode: "iios", googleClientId: null, emailCode: true },
    "/v1/auth/email/start": { sent: true },
  });
  show();
  await userEvent.type(await screen.findByLabelText("E-mail"), "lan@x.vn");
  await userEvent.click(screen.getByRole("button", { name: "Gửi mã" }));
  const code = await screen.findByLabelText(/Mã 6 số/);
  const go = screen.getByRole<HTMLButtonElement>("button", { name: "Đăng nhập" });
  await userEvent.type(code, "12a345");
  expect(go.disabled).toBe(true);
  await userEvent.type(code, "6");
  expect(go.disabled).toBe(false);
  expect(screen.queryByText(/tài khoản thử/)).toBeNull();
});
it("says when the server cannot be reached", async () => {
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("x")));
  show();
  expect((await screen.findByRole("alert")).textContent).toContain("Không kết nối được");
});
