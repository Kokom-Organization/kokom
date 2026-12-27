import { useEffect } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { MemberPosition, Pin } from '../types.ts';

function MapCenterSync({ center, overview }: { center: [number, number]; overview: boolean }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, overview ? 5 : 14);
  }, [center[0], center[1], overview, map]);
  return null;
}

function MapClickHandler({
  enabled,
  onPick,
}: {
  enabled: boolean;
  onPick: (coords: { lat: number; lng: number }) => void;
}) {
  useMapEvents({
    click(event) {
      if (!enabled) return;
      onPick({
        lat: Number(event.latlng.lat.toFixed(5)),
        lng: Number(event.latlng.lng.toFixed(5)),
      });
    },
  });
  return null;
}

export interface LocationMapProps {
  center: [number, number];
  overview?: boolean;
  currentUserId: string;
  userNames: Record<string, string>;
  positions: MemberPosition[];
  pins: Pin[];
  pinDropMode: boolean;
  draftPin: { lat: number; lng: number } | null;
  onMapPick: (coords: { lat: number; lng: number }) => void;
}

export function LocationMap({
  center,
  overview = false,
  currentUserId,
  userNames,
  positions,
  pins,
  pinDropMode,
  draftPin,
  onMapPick,
}: LocationMapProps) {
  return (
    <div className={`kl-map-frame ${pinDropMode ? 'kl-map-pin-mode' : ''}`}>
      <MapContainer center={center} zoom={14} className="kl-map-canvas" scrollWheelZoom>
        <MapCenterSync center={center} overview={overview} />
        <MapClickHandler enabled={pinDropMode} onPick={onMapPick} />
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {positions.map((pos) => {
          const isMe = pos.userId === currentUserId;
          const label = isMe ? 'You' : (userNames[pos.userId] ?? 'Group member');
          return (
            <CircleMarker
              key={pos.userId}
              center={[pos.lat, pos.lng]}
              radius={isMe ? 10 : 8}
              pathOptions={{
                color: isMe ? '#1d4ed8' : '#15803d',
                fillColor: isMe ? '#3b82f6' : '#22c55e',
                fillOpacity: 0.85,
              }}
            >
              <Popup>
                <strong>{label}</strong>
                <br />
                {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}
                <br />
                Updated: {new Date(pos.lastUpdated).toLocaleTimeString()}
              </Popup>
            </CircleMarker>
          );
        })}

        {pins.map((pin) => (
          <CircleMarker
            key={pin.id}
            center={[pin.lat, pin.lng]}
            radius={8}
            pathOptions={{ color: '#b91c1c', fillColor: '#ef4444', fillOpacity: 0.85 }}
          >
            <Popup>
              <strong>Pin</strong> ({userNames[pin.createdBy] ?? 'Group member'})
              <br />
              {pin.note ?? 'No note'}
              <br />
              Expires: {new Date(pin.expiresAt).toLocaleTimeString()}
            </Popup>
          </CircleMarker>
        ))}

        {draftPin && (
          <CircleMarker
            center={[draftPin.lat, draftPin.lng]}
            radius={7}
            pathOptions={{
              color: '#9333ea',
              fillColor: '#c084fc',
              fillOpacity: 0.7,
              dashArray: '4 4',
            }}
          >
            <Popup>New pin location</Popup>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}
