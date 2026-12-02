import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const bridge = process.env.FB_BRIDGE ?? "http://127.0.0.1:8080";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: true, port: 5173, proxy: { "/api": bridge, "/g": bridge, "/fonts": bridge } },
  build: { target: "es2022", sourcemap: false },
  test: { environment: "node" },
});
