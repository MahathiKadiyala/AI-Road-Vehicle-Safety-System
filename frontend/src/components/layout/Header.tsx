import { Menu, MapPin, Phone, User, LogOut } from 'lucide-react';
import type { UserProfile } from '../../types';
import { places, placeAt } from '../../locations';

interface HeaderProps {
  onToggleMobileMenu: () => void;
  currentUser: UserProfile | null;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onEmergency: () => void;
  onPlace: (place: typeof places[number]) => void;
  point: { lat: number; lon: number };
  emergency: boolean;
}

export function Header({onToggleMobileMenu, currentUser, onOpenAuthModal, onLogout,
  onEmergency, onPlace, point, emergency}: HeaderProps) {
  const place = placeAt(point.lat, point.lon);
  return <header className="ui-app-header gap-2">
    <div className="flex items-center gap-1 min-w-0">
      <button className="lg:hidden px-1" aria-label="Open navigation sidebar" onClick={onToggleMobileMenu}><Menu/></button>
      <MapPin className="hidden sm:block shrink-0" size={22}/>
      <select aria-label="Map area" className="place-picker min-w-0" value={place?.name ?? ''}
        onChange={e => {
          const next = places.find(p => p.name === e.target.value);
          if (next) onPlace(next);
        }}>
        {!place && <option value="">Map point</option>}
        {places.map(p => <option key={p.name}>{p.name}</option>)}
      </select>
    </div>
    <div className="flex items-center gap-2 sm:gap-4 shrink-0">
      <button onClick={onEmergency} aria-current={emergency ? 'page' : undefined} className="emergency-link">
        <Phone size={17}/> Emergency
      </button>
      {currentUser ? <button aria-label="Sign out" onClick={onLogout} className="flex gap-2 items-center">
        <span className="hidden sm:block rounded-full bg-teal-100 p-2 font-bold">{(currentUser.full_name || currentUser.email).slice(0,2).toUpperCase()}</span>
        <LogOut size={19}/></button> :
        <button aria-label="Sign in" className="account-link" onClick={onOpenAuthModal}><User size={19}/><span className="hidden sm:block">Sign in</span></button>}
    </div>
  </header>;
}
export default Header;
