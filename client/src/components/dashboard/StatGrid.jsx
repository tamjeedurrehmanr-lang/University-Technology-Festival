export default function StatGrid({ items }) {
  return (
    <div className="dashboard-stats">
      {items.map(([label, value, note]) => (
        <div className="dashboard-stat" key={label}>
          <span>{label}</span>
          <strong>{value ?? '—'}</strong>
          <small>{note}</small>
        </div>
      ))}
    </div>
  );
}
