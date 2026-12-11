import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** OpenStreetMap + Leaflet (no API key). Shows the campus circle; click to move it. */
export default function MapPicker({ lat, lng, radius, onPick, marker, height = 320 }) {
  const el = useRef(null);
  const map = useRef(null);
  const layers = useRef({});

  useEffect(() => {
    map.current = L.map(el.current).setView([lat, lng], 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layers.current.circle = L.circle([lat, lng], { radius, color: '#0D9488', fillColor: '#0D9488', fillOpacity: 0.15 }).addTo(map.current);
    if (onPick) map.current.on('click', (e) => onPick(e.latlng.lat, e.latlng.lng));
    return () => { map.current.remove(); map.current = null; };
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!map.current) return;
    layers.current.circle.setLatLng([lat, lng]).setRadius(radius);
    if (!onPick) map.current.setView([lat, lng], map.current.getZoom());
  }, [lat, lng, radius, onPick]);

  useEffect(() => {
    if (!map.current) return;
    layers.current.me?.remove();
    layers.current.me = null;
    if (marker) layers.current.me = L.circleMarker([marker.lat, marker.lng], { radius: 8, color: '#1E3A5F', fillColor: '#2563EB', fillOpacity: 0.9 }).addTo(map.current);
  }, [marker]);

  return <div ref={el} style={{ height }} className="w-full rounded border border-line" role="application" aria-label="Campus map" />;
}
