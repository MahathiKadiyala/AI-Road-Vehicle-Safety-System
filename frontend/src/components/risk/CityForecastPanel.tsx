import { annualCrashes, regionalCrashes, projectNextYear } from './cityForecast';
import { bandarSource, fitRates } from './bandarSites';

export function CityForecastPanel() {
  return (
    <section className="ui-card space-y-3" aria-labelledby="ap-forecast">
      <h2 id="ap-forecast" className="ui-section-title">Andhra Pradesh · 2026 crash estimates</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {annualCrashes.map(row => (
          <div key={row.city} className="rounded-xl bg-teal-50 px-4 py-3">
            <h3 className="font-semibold">{row.city} city</h3>
            <p className="text-sm text-teal-900">
              <strong className="text-2xl tabular-nums">{projectNextYear(row[2024], row[2025]).toLocaleString('en-IN')}</strong>
              {' '}estimated crashes
            </p>
            <p className="ui-secondary">Recorded in 2025 · {row[2025].toLocaleString('en-IN')}</p>
          </div>
        ))}
      </div>
      <details className="text-sm text-slate-700">
        <summary className="text-teal-800">Machilipatnam · 7 selected sites</summary>
        <p>About {Math.round(fitRates(6).total)} crashes across these sites combined, based on the
          {' '}<a className="underline" href={bandarSource}>2020–2025 report</a>. Experimental estimate with
          limited coverage. Excludes the rest of the city.</p>
      </details>
      <details className="text-sm text-slate-700">
        <summary className="text-teal-800">State and district estimates</summary>
        <dl className="divide-y divide-slate-200">
          {regionalCrashes.map(row => (
            <div key={row.area} className="flex justify-between gap-2 py-2">
              <dt>{row.area}
                <a className="block text-xs underline" href={row.url}>{row.source}</a>
                <span className="text-xs">2024 · {row[2024].toLocaleString('en-IN')} / 2025 · {row[2025].toLocaleString('en-IN')}</span>
              </dt>
              <dd className="font-bold tabular-nums">{projectNextYear(row[2024],row[2025]).toLocaleString('en-IN')}</dd>
            </div>
          ))}
        </dl>
        <p className="ui-secondary">State totals include local areas. District figures follow the reporting boundaries in the linked police reviews. Do not add these estimates together.</p>
      </details>
      <p className="ui-secondary">These estimates extend the change from 2024 to 2025. They cannot predict risk at a map pin or along a route.</p>
      <details className="text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-teal-800">City history and sources</summary>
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
