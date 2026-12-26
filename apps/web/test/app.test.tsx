import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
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
it("signed out: offers the development people and says it is not a real sign-in", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        JSON.stringify([
          {
            orgId: "o",
            orgName: "Xưởng",
            principalId: "an",
            displayName: "An (quản trị)",
            role: "admin",
          },
        ]),
      ),
  );
  show();
  expect(await screen.findByRole("button", { name: "An (quản trị)" })).toBeTruthy();
  expect(screen.getByText(/Chưa có đăng nhập thật/)).toBeTruthy();
});
it("says when the server cannot be reached", async () => {
  vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("x")));
  show();
  expect((await screen.findByRole("alert")).textContent).toContain("Không kết nối được");
});
