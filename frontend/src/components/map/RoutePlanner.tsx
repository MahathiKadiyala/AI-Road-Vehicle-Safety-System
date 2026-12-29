import { MapResizeHandler } from './MapContainer';
import { placeAt } from '../../locations';
import type { Hazard } from '../../types';
import { useEffect, useMemo, useState } from 'react';
import { bandarSource, nearbyBandarSites } from '../risk/bandarSites';
import { ZoomControl, CircleMarker, MapContainer, Polyline, Popup, Rectangle, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { ArrowDownUp, LocateFixed, Route } from 'lucide-react';
import { compareRoutes, getApiErrorMessage, type RouteComparison, type RoutePoint } from '../../services/api';

function MapActions({ choose, result, center }: {
  choose: (p: RoutePoint) => void; result: RouteComparison | null; center: RoutePoint;
}) {
  const map = useMap();
  useMapEvents({ click: ({ latlng }) => choose([latlng.lat, latlng.wrap().lng]) });
  useEffect(() => {
    if (result) {
      const points = result.routes.flatMap(r => r.geometry.coordinates.map(([x,y]): RoutePoint => [y,x]));
      map.fitBounds(points, { padding: [32, 32], maxZoom: 16 });
    }
  }, [result, map]);
  useEffect(() => { map.panTo(center); }, [center, map]);
  return null;
}

const format = (point: RoutePoint) => point.map(n => n.toFixed(5)).join(', ');

export function RoutePlanner({ start, home = false, hazards = [] }: {start: RoutePoint; home?: boolean; hazards?: Hazard[]}) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState<RoutePoint | null>(null);
  const [field, setField] = useState<'Start' | 'Destination'>('Destination');
  const [result, setResult] = useState<RouteComparison | null>(null);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = result?.routes[index];
  const areas = selected?.historical_crash_areas ?? [];
  const sites = useMemo(() => selected && !result?.is_mock && !selected.is_mock
    ? nearbyBandarSites(selected.geometry.coordinates) : [], [selected, result]);
  const clear = () => { setResult(null); setError(''); setIndex(0); };
  function choose(point: RoutePoint) {
    if (busy) return;
    clear();
    if (field === 'Start') { setFrom(point); setField('Destination'); }
    else setTo(point);
  }
  function locate() {
    if (!navigator.geolocation) return setError('Location unavailable. Choose a start on the map.');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      clear(); setFrom([coords.latitude, coords.longitude]); setField('Destination'); setBusy(false);
    }, () => { setError('Choose a start on the map instead.'); setBusy(false); }, {timeout: 8000});
  }
  async function compare() {
    if (!to || busy) return;
    clear();
    setBusy(true);
    try { setResult(await compareRoutes(from, to)); }
    catch (e) { setError(getApiErrorMessage(e)); }
    finally { setBusy(false); }
  }
  const complete = result && !result.is_mock && result.routes.every(({hazard_evidence: e}) =>
    e.state === 'available' && !e.has_more && !e.missing_geometry_count);
  const counts = result?.routes.map(r => r.hazard_evidence.returned_count ?? 0) ?? [];
  const least = complete && Math.min(...counts) < Math.max(...counts) ? Math.min(...counts) : -1;

  const floating = home && !result;
  return <div className={floating ? 'home-planner' : 'grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] items-start'}>
    <div className="route-fields space-y-3">
    <section className="ui-card space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex-1 space-y-2">
          {(['Start','Destination'] as const).map(label => {
            const value = label === 'Start' ? from : to;
            return <button key={label} disabled={busy} aria-pressed={field === label}
              className={`w-full text-left rounded-xl border p-3 ${field===label ? 'bg-blue-50 border-blue-500' : 'border-slate-200'}`}
              onClick={() => setField(label)}>
              <span className="font-semibold text-sm">{label}</span>
              <span className="block text-sm text-slate-600">{value ? placeAt(...value)?.name ?? format(value) : 'Pick on the map'}</span>
            </button>;
          })}
        </div>
        <button aria-label="Swap endpoints" className="ui-button ui-button-ghost" disabled={!to || busy}
          onClick={() => { if(to) { clear(); setFrom(to); setTo(from); } }}><ArrowDownUp size={18}/></button>
      </div>
      <button className="flex gap-2 items-center text-blue-700 text-sm font-semibold" disabled={busy} onClick={locate}>
        <LocateFixed size={16}/> Start at my location
      </button>
      <button className="ui-button ui-button-primary w-full" disabled={!to || busy || format(from)===format(to)}
        onClick={compare}><Route size={18}/>{busy ? 'Working…' : 'Compare routes'}</button>
      <p className="text-xs text-slate-600">Comparing sends both points to <a className="underline" href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">OSRM</a>, which logs requests.</p>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </section>
    {result && <section aria-label="Driving routes" className="space-y-2">
      {result.is_mock && <strong>Demo routes only</strong>}
      {result.routes.map((r,i) => {
        const e = r.hazard_evidence;
        return <button key={r.route_id} aria-pressed={i===index} onClick={()=>setIndex(i)}
          className={`text-left w-full border rounded-xl p-3 ${index===i?'bg-blue-50 border-blue-500':'bg-white border-slate-200'}`}>
          <span className="font-bold">{Math.max(1,Math.round(r.estimated_duration_seconds/60))} min</span>
          <span className="ml-2 text-slate-600">{(r.distance_meters/1000).toFixed(1)} km</span>
          <span className="block text-sm">{e.state==='available' ? `${e.returned_count}${e.has_more?'+':''} report${e.returned_count === 1 && !e.has_more ? '' : 's'}` : 'Report data unavailable'}
            {counts[i]===least && <strong className="text-blue-700"> · Fewest reports</strong>}</span>
          {!!r.historical_crash_areas?.length && <span className="block text-sm font-medium text-amber-900">
            Overlaps historical crash areas · {r.historical_crash_areas.length}
          </span>}
        </button>;
      })}
      <p className="text-xs text-slate-600">Active reports within {result.corridor_width_meters} m. Coverage may be incomplete.</p>
      {result.routes.some(r => r.historical_crash_areas?.length) &&
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          {areas.length > 0 && <strong>{[...new Set(areas.map(a => a.locality))].join(', ')}. </strong>}
          <a className="underline" href="https://doi.org/10.1007/s12145-024-01271-0" target="_blank" rel="noreferrer">NH16 study, 2014–2016</a>.
          {' '}Shading marks approximate historical areas. It cannot establish current road risk or safety elsewhere.
        </p>}
      {sites.length > 0 && <p className="text-sm text-amber-950">
        Within about 100 m of <a className="underline" href={bandarSource}>reported sites, 2020–2025</a>
        {' · '}{sites.join(', ')}. Approximate locations only. Current road risk is unknown.
      </p>}
      {selected?.hazard_evidence.hazards?.map(h=><p key={h.id} className="text-sm break-words">{h.title} · {h.severity}</p>)}
    </section>}
    </div>
    <div className="route-map relative z-0 rounded-2xl overflow-hidden border border-slate-200 lg:row-span-2">
      <MapContainer center={from} zoom={placeAt(...start)?.zoom ?? 13} zoomControl={false} className="h-[45vh] lg:h-[67vh]">
        <MapResizeHandler />
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · OSRM · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>' />
        <ZoomControl position="topright"/>
        {!result && hazards.map(h => <CircleMarker key={h.id} center={[h.latitude,h.longitude]}
          radius={8} pathOptions={{color:'white', fillColor:h.severity === 'critical' ? '#b91c1c' : '#ed8b35', fillOpacity:1}}
          bubblingMouseEvents={false}><Popup>{h.title} · {h.severity}</Popup></CircleMarker>)}
        <MapActions choose={choose} result={result} center={from}/>
        {areas.map(({area_id, bounds: [west,south,east,north]}) =>
          <Rectangle key={area_id} bounds={[[south,west],[north,east]]} interactive={false}
            pathOptions={{color:'#b45309', fillOpacity:0.16, weight:2, dashArray:'5 4'}} />)}
        {result?.routes.map((r,i) => <Polyline key={r.route_id}
          positions={r.geometry.coordinates.map(([x,y]): RoutePoint => [y,x])}
          pathOptions={{color:i===index?'#087873':'#64748b',weight:i===index?6:4,opacity:i===index?0.95:0.55}}
          eventHandlers={{click:()=>setIndex(i)}} bubblingMouseEvents={false}/>)}
        {[from,to].map((p,i) => p && <CircleMarker key={i} center={p} radius={9}
          pathOptions={{color:'white',fillColor:i?'#c92c28':'#087873',fillOpacity:1}}>
          <Tooltip permanent direction="top" offset={[0,-6]}>{i?'B':'A'}</Tooltip>
        </CircleMarker>)}
        {selected?.hazard_evidence.hazards?.map(h => <CircleMarker key={h.id} center={[h.latitude,h.longitude]}
          radius={7} pathOptions={{color:'#fff',fillColor:'#e11d48',fillOpacity:1}}>
          <Popup>{h.title} · {h.severity}</Popup>
        </CircleMarker>)}
      </MapContainer>
    </div>
  </div>;
}
