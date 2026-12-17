export default function Panel({ title, children, className = '' }) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-heading"><h2>{title}</h2></div>
      {children}
    </section>
  );
}
