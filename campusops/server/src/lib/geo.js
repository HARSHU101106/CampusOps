const R = 6371000; // metres

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function checkFence(lat, lng, fence) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !fence) return { inside: false, distance: null };
  const distance = distanceMeters(lat, lng, fence.lat, fence.lng);
  return { inside: distance <= fence.radius_m, distance: Math.round(distance) };
}
