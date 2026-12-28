// City centres are map shortcuts, never a substitute for device location.
export const places = [
  { name: 'Vijayawada', lat: 16.5062, lon: 80.6480, zoom: 13 },
  { name: 'Andhra Pradesh', lat: 16.5131, lon: 80.5165, zoom: 6 },
  { name: 'Visakhapatnam', lat: 17.6868, lon: 83.2185, zoom: 13 },
  { name: 'Guntur', lat: 16.3067, lon: 80.4365, zoom: 13 },
  { name: 'Tirupati', lat: 13.6288, lon: 79.4192, zoom: 13 },
  { name: 'Kurnool', lat: 15.8281, lon: 78.0373, zoom: 13 },
  { name: 'Nellore', lat: 14.4426, lon: 79.9865, zoom: 13 },
  { name: 'Rajamahendravaram', lat: 17.0005, lon: 81.8040, zoom: 13 },
];
export const defaultPlace = places[0];
export const placeAt = (lat: number, lon: number) =>
  places.find(p => p.lat === lat && p.lon === lon);
