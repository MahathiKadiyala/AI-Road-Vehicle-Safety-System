import { annualCrashes, projectNextYear } from './cityForecast';

export function CityForecastPanel() {
  return (
    <section className="ui-card space-y-3" aria-labelledby="ap-forecast">
      <h2 id="ap-forecast" className="ui-section-title">Andhra Pradesh · 2026 citywide forecast</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {annualCrashes.map(row => (
          <div key={row.city} className="rounded-xl bg-teal-50 px-4 py-3">
            <h3 className="font-semibold">{row.city}</h3>
            <p className="text-sm text-teal-900">
              <strong className="text-2xl tabular-nums">{projectNextYear(row[2024], row[2025]).toLocaleString('en-IN')}</strong>
              {' '}estimated crashes
            </p>
            <p className="ui-secondary">Recorded in 2025 · {row[2025].toLocaleString('en-IN')}</p>
          </div>
        ))}
      </div>
      <p className="ui-secondary">These estimates extend the change from 2024 to 2025 across each city. They cannot predict risk at a map pin or along a route.</p>
      <details className="text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-teal-800">History and sources</summary>
        <table className="my-3 w-full text-right tabular-nums text-xs sm:text-sm">
          <thead><tr><th className="text-left">City</th><th>2023</th><th>2024</th><th>2025</th></tr></thead>
          <tbody>{annualCrashes.map(row => (
            <tr key={row.city}><th className="text-left">{row.city}</th>
              <td>{row[2023]}</td><td>{row[2024]}</td><td>{row[2025]}</td></tr>
          ))}</tbody>
        </table>
        <p>Only one year was available to compare methods. Changes in traffic or reporting could shift the totals substantially.</p>
        <p className="mt-2">MoRTH · Road Accidents in India{' '}
          <a className="underline" href="https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%20-%202024.pdf#page=120">2024</a>
          {' and '}<a className="underline" href="https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf#page=123">2025</a>
        </p>
      </details>
    </section>
  );
}
