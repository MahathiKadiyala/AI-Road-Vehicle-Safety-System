import { AlertTriangle, ArrowRight, Camera, Car } from 'lucide-react';
import type { Hazard } from '../../types';
import { RoutePlanner } from '../map/RoutePlanner';

interface HomeViewProps {
  onNavigate: (tab: string) => void;
  hazards: Hazard[];
  hazardsError: string | null;
  selectedCoord: {lat: number; lon: number};
}

const actions = [
  { id: 'hazards', label: 'Report a hazard', icon: AlertTriangle },
  { id: 'damage', label: 'Check a photo', icon: Camera },
  { id: 'vehicle', label: 'Check a vehicle', icon: Car },
];

export function HomeView({onNavigate, hazards, hazardsError, selectedCoord}: HomeViewProps) {
  return <div className="space-y-5">
    <h1 className="ui-page-title">Where are you headed?</h1>
    {hazardsError && <p role="alert">Reports could not be loaded.</p>}
    <RoutePlanner home start={[selectedCoord.lat, selectedCoord.lon]}
      hazards={hazards.filter(h => !['dismissed','resolved'].includes(h.status))}/>
    <nav aria-label="Quick actions" className="grid gap-3 md:grid-cols-3">
      {actions.map(({id,label,icon: Icon}) =>
        <button key={id} onClick={()=>onNavigate(id)} className="ui-card flex items-center gap-3 font-bold text-left hover:border-teal-600">
          <Icon size={28} className={id === 'hazards' ? 'text-orange-500' : 'text-teal-700'}/>
          {label}<ArrowRight className="ml-auto" size={20}/>
        </button>)}
    </nav>
  </div>;
}
