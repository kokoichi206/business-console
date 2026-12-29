export function SortHeader({
  active,
  asc,
  label,
  title,
  onClick,
}: {
  active: boolean;
  asc: boolean;
  label: string;
  title?: string | undefined;
  onClick: () => void;
}) {
  return (
    <th
      scope="col"
      title={title}
      aria-sort={active ? (asc ? "ascending" : "descending") : undefined}
    >
      <button onClick={onClick}>
        {label}
        <svg
          aria-hidden="true"
          width="12"
          height="16"
          viewBox="0 0 12 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path opacity={active && !asc ? 0 : 1} d="M2 7l4-4 4 4" />
          <path opacity={active && asc ? 0 : 1} d="M2 9l4 4 4-4" />
        </svg>
      </button>
    </th>
  );
}
