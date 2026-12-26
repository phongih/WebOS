import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react() as never],
  server: {
    host: "127.0.0.1",
    port: 5180,
    proxy: { "/v1": process.env.WEBOS_API ?? "http://127.0.0.1:8795" },
  },
  preview: {
    host: "127.0.0.1",
    port: 5180,
    proxy: { "/v1": process.env.WEBOS_API ?? "http://127.0.0.1:8795" },
  },
  test: { environment: "jsdom" },
});
