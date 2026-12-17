import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, Navigation } from 'lucide-react';
import { buildGoogleMapsDirUrl } from '../../lib/maps';

export function InteractiveLeafletMap({
  currentLocation,
  todaySchedules = [],
  focusPoint = null,
  heightClass = 'h-72 sm:h-80',
  pickMode = false,
  pickedCoords = null,
  onPickLocation = null,
  showControls = true
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const userMarkerRef = useRef(null);
  const [userCoords, setUserCoords] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [locError, setLocError] = useState('');
  const [leafletMissing, setLeafletMissing] = useState(false);
  const [tileErrorCount, setTileErrorCount] = useState(0);

  const curLat = currentLocation?.latitude;
  const curLng = currentLocation?.longitude;
  const curHouse = currentLocation?.house;

  useEffect(() => {
    if (!containerRef.current) return;
    if (typeof window.L === 'undefined') {
      setLeafletMissing(true);
      return;
    }
    if (mapRef.current) return;

    const initialLat = focusPoint?.lat ?? pickedCoords?.lat ?? curLat ?? 17.4892;
    const initialLng = focusPoint?.lng ?? pickedCoords?.lng ?? curLng ?? 78.3929;

    const map = window.L.map(containerRef.current, {
      zoomControl: true
    }).setView([initialLat, initialLng], 15);

    const tileLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    });
    tileLayer.on('tileerror', () => {
      setTileErrorCount((c) => c + 1);
    });
    tileLayer.on('tileload', () => {
      setTileErrorCount(0);
    });
    tileLayer.addTo(map);

    layerGroupRef.current = window.L.layerGroup().addTo(map);
    mapRef.current = map;

    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      userMarkerRef.current = null;
    };
  }, []);

  // Click-to-pick listener for coordinator/admin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handler = (e) => {
      if (pickMode && onPickLocation) {
        const lat = Math.round(e.latlng.lat * 1e6) / 1e6;
        const lng = Math.round(e.latlng.lng * 1e6) / 1e6;
        onPickLocation(lat, lng);
      }
    };
    map.on('click', handler);
    return () => map.off('click', handler);
  }, [pickMode, onPickLocation]);

  // Render markers whenever state changes
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || typeof window.L === 'undefined') return;

    group.clearLayers();

    // Completed & Upcoming markers from today's schedule
    todaySchedules.forEach((sch) => {
      const h = sch.house;
      if (!h || typeof h.latitude !== 'number' || typeof h.longitude !== 'number') return;
      if (curHouse && h.id === curHouse.id) return;

      if (sch.status === 'Completed') {
        const icon = window.L.divIcon({
          className: '',
          html: '<div class="leaflet-completed-pin">✓</div>',
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });
        window.L.marker([h.latitude, h.longitude], { icon })
          .bindPopup(`<strong>${h.name}</strong><br/>Completed (${sch.planned_time})`)
          .addTo(group);
      } else if (sch.status === 'Scheduled') {
        const icon = window.L.divIcon({
          className: '',
          html: `<div class="leaflet-upcoming-pin">${sch.sequence}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        window.L.marker([h.latitude, h.longitude], { icon })
          .bindPopup(`<strong>Next #${sch.sequence}: ${h.name}</strong><br/>Planned: ${sch.planned_time}`)
          .addTo(group);
      }
    });

    // Current House Beacon
    if (typeof curLat === 'number' && typeof curLng === 'number') {
      const beaconIcon = window.L.divIcon({
        className: '',
        html:
          '<div class="leaflet-beacon-wrap">' +
          '<span class="leaflet-beacon-ring"></span>' +
          '<span class="leaflet-beacon-core"></span>' +
          '</div>',
        iconSize: [42, 42],
        iconAnchor: [21, 21]
      });
      window.L.marker([curLat, curLng], { icon: beaconIcon, zIndexOffset: 500 })
        .bindPopup(
          `<strong>📍 WE ARE HERE: ${curHouse?.name || 'Carol Group'}</strong><br/>${curHouse?.address || ''}`
        )
        .addTo(group);
    }

    // Focus or Picked marker
    if (pickMode && pickedCoords && typeof pickedCoords.lat === 'number') {
      window.L.circleMarker([pickedCoords.lat, pickedCoords.lng], {
        radius: 10,
        color: '#0F3D2E',
        fillColor: '#C9962D',
        fillOpacity: 0.9,
        weight: 3
      })
        .bindPopup('Selected pin location')
        .addTo(group);
    }

    if (focusPoint && typeof focusPoint.lat === 'number') {
      window.L.circleMarker([focusPoint.lat, focusPoint.lng], {
        radius: 10,
        color: '#B8322E',
        fillColor: '#F59E0B',
        fillOpacity: 0.9,
        weight: 3
      })
        .bindPopup(`<strong>${focusPoint.label || 'Shared Location'}</strong>`)
        .addTo(group)
        .openPopup();
      map.setView([focusPoint.lat, focusPoint.lng], 16);
    } else if (pickedCoords && typeof pickedCoords.lat === 'number' && pickMode) {
      map.setView([pickedCoords.lat, pickedCoords.lng], 16);
    } else if (typeof curLat === 'number' && typeof curLng === 'number') {
      map.setView([curLat, curLng], 15);
    }
  }, [curLat, curLng, curHouse, todaySchedules, focusPoint, pickMode, pickedCoords]);

  function handleShowMyLocation() {
    setLocError('');
    setGpsAccuracy(null);
    if (!navigator.geolocation) {
      setLocError('GPS is not supported on this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const acc = Math.round(pos.coords.accuracy || 0);
        setUserCoords({ lat, lng });
        setGpsAccuracy(acc);

        const map = mapRef.current;
        if (map && typeof window.L !== 'undefined') {
          if (userMarkerRef.current) {
            userMarkerRef.current.setLatLng([lat, lng]);
          } else {
            const uIcon = window.L.divIcon({
              className: '',
              html: '<div class="leaflet-user-pin"></div>',
              iconSize: [16, 16],
              iconAnchor: [8, 8]
            });
            userMarkerRef.current = window.L.marker([lat, lng], { icon: uIcon })
              .bindPopup(`Your GPS Position (±${acc}m)`)
              .addTo(map);
          }
          map.setView([lat, lng], 15);
        }
      },
      (err) => {
        if (err?.code === 1) {
          setLocError('Location permission denied. Enable GPS to view your position.');
        } else if (err?.code === 3) {
          setLocError('GPS request timed out. Move near a window or open Google Maps directly.');
        } else {
          setLocError('Unable to determine GPS position right now.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  const navUrl = buildGoogleMapsDirUrl(curLat, curLng, curHouse?.address, curHouse?.mapsUrl);

  return (
    <div className="space-y-2.5">
      <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-[#E6DFD3] bg-[#E4EFEA]`}>
        {leafletMissing ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center space-y-2">
            <p className="text-sm font-bold text-[#0F3D2E]">
              Interactive map tiles unavailable right now
            </p>
            <p className="text-xs text-[#4E5D56] max-w-sm">
              {curHouse?.name ? `${curHouse.name}: ${curHouse.address}` : 'You can still navigate directly using Google Maps.'}
            </p>
            {navUrl && (
              <a
                href={navUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F3D2E] text-white text-xs font-bold"
              >
                <Navigation className="w-3.5 h-3.5" />
                Open in Google Maps
              </a>
            )}
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-full z-0" />
        )}

        {tileErrorCount > 2 && !leafletMissing && (
          <div className="absolute bottom-3 left-3 right-3 z-10 flex justify-center pointer-events-none">
            <span className="px-3 py-1 rounded-full bg-amber-100/95 border border-amber-300 text-amber-900 text-[11px] font-bold shadow">
              Map tiles failed to load (network/offline). Use &ldquo;Open Route&rdquo; for Google Maps navigation.
            </span>
          </div>
        )}

        {pickMode && !leafletMissing && (
          <div className="absolute top-3 left-3 right-3 z-10 pointer-events-none flex justify-center">
            <span className="px-3 py-1.5 rounded-full bg-[#0F3D2E]/90 text-white text-xs font-semibold shadow">
              Tap anywhere on the map to place the carol house pin
            </span>
          </div>
        )}
      </div>

      {gpsAccuracy !== null && gpsAccuracy > 150 && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
          Low GPS accuracy (±{gpsAccuracy}m). Wait outdoors briefly before sharing a pickup pin.
        </p>
      )}

      {showControls && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E5D56]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B8322E]" /> Current
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#C9962D]" /> Upcoming
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0F3D2E]" /> Completed
            </span>
            {userCoords && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> You
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShowMyLocation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-[#E6DFD3] bg-white hover:bg-[#FAF7F2] text-[#18211D] cursor-pointer"
            >
              <LocateFixed className="w-3.5 h-3.5 text-[#0F3D2E]" />
              My Location
            </button>
            {navUrl && (
              <a
                href={navUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0F3D2E] hover:bg-[#175742] text-white"
              >
                <Navigation className="w-3.5 h-3.5" />
                Open Route
              </a>
            )}
          </div>
        </div>
      )}

      {locError && <p className="text-xs text-[#B8322E]">{locError}</p>}
    </div>
  );
}
