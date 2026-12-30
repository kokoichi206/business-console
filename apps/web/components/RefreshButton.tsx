export function RefreshButton({
  target,
  busy,
  onClick,
}: {
  target: string;
  busy: boolean;
  onClick: () => void;
}) {
  const action = busy ? "更新中…" : "更新";
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={target + "を" + action}
      onClick={onClick}
    >
      {action}
    </button>
  );
}
