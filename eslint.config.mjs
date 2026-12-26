import { defineConfig } from "eslint/config";
import next from "eslint-config-next";
import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default defineConfig([
  {
    ignores: [
      ".zcode-site/**",
      ".next/**",
      "node_modules/**",
      "stage/**",
      "dist/**",
    ],
  },
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    extends: [...next],
  },
  {
    ...firebaseRulesPlugin.configs["flat/recommended"],
    files: ["**/*.rules"],
  },
]);
