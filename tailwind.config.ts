import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#080a0c",
        ink2: "#0e1216",
        panel: "#12181d",
        panel2: "#182027",
        line: "#243039",
        mist: "#8b9aa6",
        paper: "#e9eff3",
        ember: "#ff6a2b",
        amber: "#ffb020",
        danger: "#ff3b3b",
        ok: "#35d08a",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "Cascadia Code", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
