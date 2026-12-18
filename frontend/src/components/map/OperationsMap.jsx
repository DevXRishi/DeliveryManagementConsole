import "leaflet/dist/leaflet.css";
import { memo, useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import { Crosshair } from "@phosphor-icons/react";
import StatusBadge from "../common/StatusBadge.jsx";
import { formatCoordinates, formatTime } from "../../utils/formatters.js";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  computeMapViewportBounds,
  toLatLngTuple,
} from "../../utils/mapHelpers.js";

const STORE_MARKER_ICON = L.divIcon({
  className: "dmc-map-icon",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  popupAnchor: [0, -14],
  html: `<div style="width:28px;height:28px;border-radius:7px;background:#0F172A;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-family:'Fira Code',monospace;font-size:11px;font-weight:700;">S</div>`,
});

const riderIconCache = new Map();

function getRiderMarkerIcon({ isSelected, isOnline, activeOrderCount }) {
  const safeCount = Math.max(0, Math.min(2, Number(activeOrderCount) || 0));
  const cacheKey = `${isSelected ? 1 : 0}:${isOnline ? 1 : 0}:${safeCount}`;
  if (riderIconCache.has(cacheKey)) {
    return riderIconCache.get(cacheKey);
  }

  let fill = "#64748B";
  if (isOnline) {
    fill = safeCount > 0 ? "#EA580C" : "#16A34A";
  } else if (safeCount > 0) {
    fill = "#475569";
  }

  const ring = isSelected
    ? "box-shadow:0 0 0 4px rgba(37,99,235,0.35), 0 2px 8px rgba(15,23,42,0.32);border:2.5px solid #2563EB;"
    : "box-shadow:0 2px 6px rgba(15,23,42,0.28);border:2px solid #FFFFFF;";

  const badgeHtml =
    safeCount > 0
      ? `<span style="position:absolute;top:-5px;right:-5px;width:16px;height:16px;border-radius:9999px;background:#0F172A;border:1.5px solid #FFFFFF;color:#FFFFFF;font-family:'Fira Code',monospace;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">${safeCount}</span>`
      : "";

  const icon = L.divIcon({
    className: "dmc-map-icon",
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
    html: `<div style="position:relative;width:30px;height:30px;border-radius:9999px;background:${fill};${ring}display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-family:'Fira Code',monospace;font-size:11px;font-weight:700;">R${badgeHtml}</div>`,
  });

  riderIconCache.set(cacheKey, icon);
  return icon;
}

const customerIconCache = new Map();

function getCustomerMarkerIcon(isCurrentTarget) {
  const key = isCurrentTarget ? "target" : "queued";
  if (customerIconCache.has(key)) {
    return customerIconCache.get(key);
  }

  const bg = isCurrentTarget ? "#EA580C" : "#2563EB";
  const icon = L.divIcon({
    className: "dmc-map-icon",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${bg};border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-family:'Fira Code',monospace;font-size:10px;font-weight:700;">C</div>`,
  });

  customerIconCache.set(key, icon);
  return icon;
}

const POLYLINE_STYLES = {
  to_store: {
    color: "#2563EB",
    weight: 3.5,
    opacity: 0.9,
  },
  to_customer: {
    color: "#EA580C",
    weight: 3.5,
    opacity: 0.95,
  },
  planned_delivery: {
    color: "#64748B",
    weight: 2.5,
    opacity: 0.75,
    dashArray: "6 6",
  },
};

const StoreMarker = memo(function StoreMarker({ lat, lng, name, address }) {
  const position = useMemo(() => [lat, lng], [lat, lng]);

  return (
    <Marker position={position} icon={STORE_MARKER_ICON}>
      <Popup>
        <div className="space-y-1 text-xs text-slate-900">
          <p className="font-bold">{name}</p>
          <p className="text-slate-600">{address}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {formatCoordinates(lat, lng)}
          </p>
        </div>
      </Popup>
    </Marker>
  );
});

const CustomerMarker = memo(function CustomerMarker({
  orderId,
  customerName,
  status,
  storeName,
  lat,
  lng,
  isCurrentTarget,
}) {
  const position = useMemo(() => [lat, lng], [lat, lng]);
  const icon = getCustomerMarkerIcon(isCurrentTarget);

  return (
    <Marker position={position} icon={icon}>
      <Popup>
        <div className="space-y-1 text-xs text-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-bold">Order #{orderId}</span>
            <StatusBadge status={status} compact />
          </div>
          <p className="font-medium">{customerName}</p>
          <p className="text-slate-600">From {storeName}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {formatCoordinates(lat, lng)}
          </p>
        </div>
      </Popup>
    </Marker>
  );
});

const RiderMarker = memo(function RiderMarker({
  riderId,
  lat,
  lng,
  name,
  isSelected,
  isOnline,
  activeOrderCount,
  updatedAt,
  onSelectRider,
}) {
  const position = useMemo(() => [lat, lng], [lat, lng]);
  const eventHandlers = useMemo(
    () => ({
      click: () => onSelectRider?.(riderId),
    }),
    [onSelectRider, riderId]
  );
  const icon = getRiderMarkerIcon({
    isSelected,
    isOnline,
    activeOrderCount,
  });

  return (
    <Marker
      position={position}
      icon={icon}
      zIndexOffset={isSelected ? 500 : 100}
      eventHandlers={eventHandlers}
    >
      <Popup>
        <div className="space-y-1 text-xs text-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">{name}</span>
            <span className="font-mono text-[11px] text-slate-600">
              {activeOrderCount}/2
            </span>
          </div>
          <p className="text-slate-600">
            {isOnline ? "Online" : "Offline"}
            {activeOrderCount > 0 ? ` · ${activeOrderCount} active` : " · Idle"}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {formatCoordinates(lat, lng)}
          </p>
          <p className="text-[11px] text-slate-500">
            Updated {formatTime(updatedAt)}
          </p>
        </div>
      </Popup>
    </Marker>
  );
});

const RouteLegPolyline = memo(function RouteLegPolyline({
  fromLat,
  fromLng,
  toLat,
  toLng,
  legType,
}) {
  const positions = useMemo(
    () => [
      [fromLat, fromLng],
      [toLat, toLng],
    ],
    [fromLat, fromLng, toLat, toLng]
  );

  return (
    <Polyline positions={positions} pathOptions={POLYLINE_STYLES[legType]} />
  );
});

function MapViewportController({ focusRequest, allBounds }) {
  const map = useMap();
  const hasFittedInitialRef = useRef(false);
  const lastFocusNonceRef = useRef(null);
  const allBoundsRef = useRef(allBounds);

  useEffect(() => {
    allBoundsRef.current = allBounds;
    if (!hasFittedInitialRef.current && allBounds.length > 0) {
      hasFittedInitialRef.current = true;
      if (allBounds.length === 1) {
        map.setView(allBounds[0], DEFAULT_MAP_ZOOM);
      } else {
        map.fitBounds(allBounds, { padding: [36, 36], maxZoom: 14 });
      }
    }
  }, [map, allBounds]);

  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === lastFocusNonceRef.current) {
      return;
    }
    lastFocusNonceRef.current = focusRequest.nonce;

    if (focusRequest.type === "fit_all") {
      const bounds = allBoundsRef.current;
      if (bounds.length === 1) {
        map.flyTo(bounds[0], DEFAULT_MAP_ZOOM, { duration: 0.45 });
      } else if (bounds.length > 1) {
        map.flyToBounds(bounds, {
          padding: [36, 36],
          maxZoom: 14,
          duration: 0.45,
        });
      } else {
        map.flyTo(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, { duration: 0.45 });
      }
      return;
    }

    if (focusRequest.type === "rider" && Array.isArray(focusRequest.coords)) {
      map.flyTo(focusRequest.coords, Math.max(map.getZoom(), 14), {
        duration: 0.45,
      });
    }
  }, [map, focusRequest]);

  return null;
}

function OperationsMap({
  stores = [],
  riders = [],
  selectedRiderId = null,
  selectedRiderLegs = { routePolylines: [], customerMarkers: [] },
  focusRequest = null,
  onSelectRider,
  onFitAll,
}) {
  const allBounds = useMemo(
    () => computeMapViewportBounds(stores, riders),
    [stores, riders]
  );

  const visibleStores = useMemo(
    () =>
      stores
        .map((store) => {
          const coords = toLatLngTuple(store.latitude, store.longitude);
          return coords ? { ...store, lat: coords[0], lng: coords[1] } : null;
        })
        .filter(Boolean),
    [stores]
  );

  const visibleRiders = useMemo(
    () =>
      riders
        .map((rider) => {
          const coords = toLatLngTuple(
            rider.currentLatitude,
            rider.currentLongitude
          );
          return coords ? { ...rider, lat: coords[0], lng: coords[1] } : null;
        })
        .filter(Boolean),
    [riders]
  );

  return (
    <div
      role="region"
      aria-label="Live operations map"
      className="relative isolate flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs bg-text"
              aria-hidden="true"
            />
            Stores ({visibleStores.length})
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full bg-online"
              aria-hidden="true"
            />
            Online Idle
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
              aria-hidden="true"
            />
            En Route
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full bg-offline"
              aria-hidden="true"
            />
            Offline
          </span>
          {selectedRiderId ? (
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                className="inline-block h-0.5 w-4 bg-primary"
                aria-hidden="true"
              />
              Active Route
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onFitAll}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text"
        >
          <Crosshair size={14} weight="bold" aria-hidden="true" />
          <span>Fit Fleet</span>
        </button>
      </div>

      <div className="h-[440px] w-full bg-surface-muted lg:h-[calc(100vh-14.5rem)] lg:min-h-[460px]">
        <MapContainer
          center={DEFAULT_MAP_CENTER}
          zoom={DEFAULT_MAP_ZOOM}
          scrollWheelZoom
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapViewportController
            focusRequest={focusRequest}
            allBounds={allBounds}
          />

          {selectedRiderLegs.routePolylines.map((leg) => (
            <RouteLegPolyline
              key={leg.id}
              fromLat={leg.positions[0][0]}
              fromLng={leg.positions[0][1]}
              toLat={leg.positions[1][0]}
              toLng={leg.positions[1][1]}
              legType={leg.legType}
            />
          ))}

          {visibleStores.map((store) => (
            <StoreMarker
              key={`store-${store.id}`}
              lat={store.lat}
              lng={store.lng}
              name={store.name}
              address={store.address}
            />
          ))}

          {selectedRiderLegs.customerMarkers.map((customer) => (
            <CustomerMarker
              key={`customer-${customer.orderId}`}
              orderId={customer.orderId}
              customerName={customer.customerName}
              status={customer.status}
              storeName={customer.storeName}
              lat={customer.position[0]}
              lng={customer.position[1]}
              isCurrentTarget={customer.isCurrentTarget}
            />
          ))}

          {visibleRiders.map((rider) => (
            <RiderMarker
              key={`rider-${rider.riderId}`}
              riderId={rider.riderId}
              lat={rider.lat}
              lng={rider.lng}
              name={rider.name}
              isSelected={rider.riderId === selectedRiderId}
              isOnline={rider.isOnline}
              activeOrderCount={rider.activeOrderCount}
              updatedAt={rider.updatedAt}
              onSelectRider={onSelectRider}
            />
          ))}
        </MapContainer>
      </div>
    </div>
  );
}

export default memo(OperationsMap);
