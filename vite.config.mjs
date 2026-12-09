import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The window's code lives in src/ and is built into dist/, which Electron loads from disk.
export default defineConfig({
  root: "src",
  base: "./",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
});
