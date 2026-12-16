import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// During development the page is served locally, the rest comes from a running server. Where that is
// says POB_BACKEND, in the environment or in a file .env.local next to this one.
const backend = process.env.POB_BACKEND ?? loadEnv("development", import.meta.dirname, "POB_").POB_BACKEND ?? "http://127.0.0.1:8092";

export default defineConfig({
	plugins: [react()],
	server: {
		port: 5183,
		proxy: {
			"/api": { target: backend, changeOrigin: true },
			"/treedata": { target: backend, changeOrigin: true },
		},
	},
	build: { target: "es2022", sourcemap: false },
});
