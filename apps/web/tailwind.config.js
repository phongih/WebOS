const v = (n) => `var(--w-${n})`;
const names = [
  "bg",
  "surface",
  "surface-2",
  "border",
  "fg",
  "muted",
  "brand",
  "brand-fg",
  "brand-weak",
  "brand-ink",
  "amber-weak",
  "amber-ink",
  "success-weak",
  "success-ink",
  "danger-weak",
  "danger-ink",
  "violet-weak",
  "violet-ink",
];
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: Object.fromEntries(names.map((n) => [n, v(n)])),
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        brand: ["Outfit", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      borderRadius: { w: "0.75rem", "w-lg": "1.125rem" },
    },
  },
};
