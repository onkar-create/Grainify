/** A risk level as icon + label, so the colour never carries the meaning alone. */
export default function StatusBadge({ level, children }) {
  return (
    <span className={`status-badge status-${level.key}`}>
      <span className="status-icon" style={{ background: level.color }} aria-hidden="true">
        {level.icon}
      </span>
      {children ?? level.label}
    </span>
  );
}
