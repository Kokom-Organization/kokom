import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, useMap } from 'react-leaflet';
import type { MemberPosition, Pin } from '../location/types.ts';

function Follow({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], 14, { animate: false });
    map.invalidateSize();
  }, [map, lat, lng]);
  return null;
}
export default function LocationPreviewMap({
  positions,
  pins,
}: {
  positions: MemberPosition[];
  pins: Pin[];
}) {
  const center = positions[0] ?? pins[0];
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={14}
      className="chat-location-map"
      dragging={false}
      scrollWheelZoom={false}
      doubleClickZoom={false}
      touchZoom={false}
      boxZoom={false}
      keyboard={false}
      zoomControl={false}
      attributionControl
    >
      <Follow lat={center.lat} lng={center.lng} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {positions.map((position) => (
        <CircleMarker
          key={position.userId}
          center={[position.lat, position.lng]}
          radius={12}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#536795', fillOpacity: 1 }}
        />
      ))}
      {pins.map((pin) => (
        <CircleMarker
          key={pin.id}
          center={[pin.lat, pin.lng]}
          radius={8}
          pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#a5233c', fillOpacity: 1 }}
        />
      ))}
    </MapContainer>
  );
}
