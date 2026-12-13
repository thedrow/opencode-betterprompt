import solid from "vite-plugin-solid";
import { defineConfig } from "vitest/config";

// The app-provided modules (like @opencode/plugin/gui) must resolve normally
// under test, so the tests use the Solid plugin directly instead of the GUI
// build plugin, which externalises them.
export default defineConfig({
  plugins: [solid()],
  test: {
    environment: "happy-dom",
    include: ["test/ui/**/*.test.tsx"],
  },
});
