import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      "src-tauri/**",
      "mvp/**",
      "prototype/**",
      "docs/**",
      "openspec/**",
      "scripts/**",
      ".workbuddy/**",
      ".claude/worktrees/**",
      ".test-temp/**",
      ".git/**"
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    ...reactHooks.configs.flat.recommended
  },
  {
    rules: {
      "no-console": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "warn"
    }
  }
);
