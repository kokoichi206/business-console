import { useState } from "react";

const choices = [
  {
    value: "auto",
    label: "端末に合わせる",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="13" rx="2.5" />
        <path d="M12 17v3m-4 0h8" />
      </>
    ),
  },
  {
    value: "light",
    label: "ライト",
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
      </>
    ),
  },
  {
    value: "dark",
    label: "ダーク",
    icon: <path d="M20.7 14.3A9 9 0 0 1 9.7 3.3a9 9 0 1 0 11 11Z" />,
  },
] as const;

export function Appearance() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  return (
    <div className="appearance" role="radiogroup" aria-label="配色">
      {choices.map(({ value, label, icon }) => (
        <label key={value}>
          <input
            type="radio"
            name="appearance"
            aria-label={label}
            checked={theme === value}
            onChange={() => {
              document.documentElement.dataset.theme = value;
              localStorage.setItem("theme", value);
              setTheme(value);
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {icon}
          </svg>
          <span aria-hidden="true">{label}</span>
        </label>
      ))}
    </div>
  );
}
