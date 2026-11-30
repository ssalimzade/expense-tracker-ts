import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Dev server proxies API calls to the Worker (`npx wrangler dev --port 8787
// --local=false`, real Neon DB) so `npm run dev` hot-reloads the UI live.
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: {
            "/api": {
                target: "http://127.0.0.1:8787",
                changeOrigin: true,
            },
        },
    },
});
