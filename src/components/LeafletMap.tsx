import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarkerPoint {
  id: number | string;
  lat: number;
  lng: number;
  label: string;
  sublabel?: string;
  priority?: string;
  isDemo?: boolean;
}

interface LeafletMapProps {
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
  markers?: MapMarkerPoint[];
  selectable?: boolean;
  selectedPosition?: [number, number] | null;
  onSelectPosition?: (lat: number, lng: number) => void;
  onMarkerClick?: (id: number | string) => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  critical: '#b91c1c',
  high: '#d97706',
  medium: '#0f766e',
  low: '#475569',
};

export function LeafletMap({
  center = [17.458, 78.391],
  zoom = 11,
  heightClass = 'h-72',
  markers = [],
  selectable = false,
  selectedPosition = null,
  onSelectPosition,
  onMarkerClick,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handler = (e: L.LeafletMouseEvent) => {
      if (selectable && onSelectPosition) {
        onSelectPosition(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      }
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [selectable, onSelectPosition]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (selectable && selectedPosition) {
      L.circleMarker(selectedPosition, {
        radius: 9,
        color: '#0b1f3a',
        weight: 2,
        fillColor: '#0d9488',
        fillOpacity: 0.9,
      })
        .bindPopup('Selected complaint location')
        .addTo(group);
      map.setView(selectedPosition, Math.max(map.getZoom(), 13));
    }

    if (markers.length > 0) {
      const bounds: L.LatLngExpression[] = [];
      for (const m of markers) {
        bounds.push([m.lat, m.lng]);
        const color = PRIORITY_COLORS[m.priority ?? 'medium'] ?? '#0f766e';
        const circle = L.circleMarker([m.lat, m.lng], {
          radius: m.priority === 'critical' ? 10 : 8,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.88,
        });
        const popupEl = document.createElement('div');
        const titleEl = document.createElement('div');
        titleEl.className = 'font-semibold text-xs text-slate-900';
        titleEl.textContent = m.label;
        popupEl.appendChild(titleEl);
        if (m.sublabel) {
          const subEl = document.createElement('div');
          subEl.className = 'text-[11px] text-slate-600 mt-0.5';
          subEl.textContent = m.sublabel + (m.isDemo ? ' (Demo)' : '');
          popupEl.appendChild(subEl);
        }
        circle.bindPopup(popupEl);
        if (onMarkerClick) {
          circle.on('click', () => onMarkerClick(m.id));
        }
        circle.addTo(group);
      }
      if (!selectedPosition && bounds.length > 1) {
        map.fitBounds(bounds as L.LatLngBoundsExpression, { padding: [28, 28], maxZoom: 14 });
      } else if (!selectedPosition && bounds.length === 1) {
        map.setView(bounds[0], 14);
      }
    }
  }, [markers, selectable, selectedPosition, onMarkerClick]);

  return (
    <div className={`w-full ${heightClass} overflow-hidden rounded-lg border border-slate-200 bg-slate-100`}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
