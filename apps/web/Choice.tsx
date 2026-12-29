export function Choice({
  name,
  choices,
  value,
  onChange,
}: {
  name: string;
  choices: readonly (readonly [string, string])[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={name}>
      {choices.map(([key, label]) => (
        <button
          key={key}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
