export function LoadingState({ label, rows = 4 }: Readonly<{ label: string; rows?: number }>) {
  return <section className="loading-state" role="status" aria-label={label} aria-busy="true">
    <span className="loading-label"><i aria-hidden="true" />{label}</span>
    <div className="loading-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <div className="loading-skeleton-row" key={index}>
        <i /><span><b /><small /></span><em />
      </div>)}
    </div>
  </section>;
}
