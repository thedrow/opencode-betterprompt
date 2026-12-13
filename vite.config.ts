import { defineConfig } from "vite";
import { gui } from "@opencode/plugin/gui/vite";

export default defineConfig({
  // public/ holds source assets (the logo is inlined in the header); nothing
  // there needs to be copied into the committed dist/ bundle.
  publicDir: false,
  plugins: [gui()],
});
