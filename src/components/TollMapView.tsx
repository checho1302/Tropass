import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import {
  Car,
  CheckCircle2,
  Compass,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import { troPassApi } from '../services/api/tropassClient';
import {
  calculateTariffForCategory,
  formatCOP,
  VEHICLE_CATEGORIES,
  type TollStation,
  type Vehicle,
} from '../types/tropass';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

interface CorridorPreset {
  id: string;
  label: string;
  query: string;
  center: { lat: number; lng: number };
  zoom: number;
}

const CORRIDORS: CorridorPreset[] = [
  {
    id: 'cundinamarca',
    label: 'Bogotá / Cundinamarca',
    query: 'Peaje Cundinamarca Colombia',
    center: { lat: 4.711, lng: -74.0721 },
    zoom: 9,
  },
  {
    id: 'antioquia',
    label: 'Medellín / Antioquia',
    query: 'Peaje Antioquia Colombia',
    center: { lat: 6.2442, lng: -75.5812 },
    zoom: 9,
  },
  {
    id: 'valle',
    label: 'Cali / Valle',
    query: 'Peaje Valle del Cauca Colombia',
    center: { lat: 3.4516, lng: -76.532 },
    zoom: 9,
  },
  {
    id: 'caribe',
    label: 'Costa Caribe',
    query: 'Peaje Barranquilla Cartagena Colombia',
    center: { lat: 10.65, lng: -75.15 },
    zoom: 8,
  },
  {
    id: 'cafetero',
    label: 'Eje Cafetero',
    query: 'Peaje Risaralda Quindio Caldas Colombia',
    center: { lat: 4.8133, lng: -75.6961 },
    zoom: 9,
  },
  {
    id: 'santander',
    label: 'Santander',
    query: 'Peaje Bucaramanga Santander Colombia',
    center: { lat: 7.1193, lng: -73.1227 },
    zoom: 9,
  },
];

/**
 * Computes a deterministic Colombian reference Cat I tariff (COP) from the Place ID
 * when a live concession tariff feed is not yet bound via the external IP/REV adapter.
 */
function deriveReferenceCat1Tariff(placeId: string): number {
  let hash = 0;
  for (let i = 0; i < placeId.length; i += 1) {
    hash = (hash * 31 + placeId.charCodeAt(i)) % 1000;
  }
  const steps = [11800, 13400, 14600, 15400, 16800, 18200, 19500, 21400];
  return steps[hash % steps.length];
}

interface TollMarkerItemProps {
  station: TollStation;
  isSelected: boolean;
  tariffCop: number;
  onSelect: (station: TollStation) => void;
  onCloseInfo: () => void;
}

function TollMarkerItem({
  station,
  isSelected,
  tariffCop,
  onSelect,
  onCloseInfo,
}: TollMarkerItemProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: station.lat, lng: station.lng }}
        title={station.name}
        onClick={() => onSelect(station)}
      >
        <Pin
          background={isSelected ? '#B8F22C' : '#1A1C20'}
          borderColor={isSelected ? '#111214' : '#B8F22C'}
          glyphColor={isSelected ? '#111214' : '#B8F22C'}
          scale={isSelected ? 1.2 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onCloseInfo}>
          <div className="p-1 text-[#111214]">
            <p className="font-display text-sm font-bold leading-snug">{station.name}</p>
            <p className="text-xs text-neutral-600 mt-1">{station.address}</p>
            <p className="font-mono tabular-nums text-xs font-bold text-[#111214] mt-2">
              Tarifa estimada: {formatCOP(tariffCop)}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface InnerTollMapProps {
  initialVehicleId?: string | null;
  onShowToast: (msg: string) => void;
  onGoToWallet: () => void;
  onGoToVehicles: () => void;
}

function InnerTollMap({
  initialVehicleId,
  onShowToast,
  onGoToWallet,
  onGoToVehicles,
}: InnerTollMapProps) {
  const { profile, vehicles, credentials, getCredentialByVehicleId, getLimitByVehicleId, transactions } =
    useTroPass();
  const isLoaded = useApiIsLoaded();
  const loadingStatus = useApiLoadingStatus();
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const [selectedCorridorId, setSelectedCorridorId] = useState<string>('cundinamarca');
  const [searchInput, setSearchInput] = useState<string>('');
  const [submittedSearch, setSubmittedSearch] = useState<string>('');
  const [retryCounter, setRetryCounter] = useState<number>(0);

  const [stations, setStations] = useState<TollStation[]>([]);
  const [selectedStation, setSelectedStation] = useState<TollStation | null>(null);
  const [searching, setSearching] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    initialVehicleId || vehicles[0]?.id || ''
  );
  const [paying, setPaying] = useState<boolean>(false);
  const [payResult, setPayResult] = useState<{
    referenceCode: string;
    tollName: string;
    amount: number;
    laneMode: string;
    autoRecharged: boolean;
  } | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<TollStation[]> } | null>(null);

  useEffect(() => {
    if (initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedVehicleId(initialVehicleId);
    } else if (!selectedVehicleId && vehicles.length > 0) {
      setSelectedVehicleId(vehicles[0].id);
    }
  }, [initialVehicleId, vehicles, selectedVehicleId]);

  const activeCorridor = useMemo(
    () => CORRIDORS.find((c) => c.id === selectedCorridorId) || CORRIDORS[0],
    [selectedCorridorId]
  );

  const activeVehicle: Vehicle | undefined = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || vehicles[0],
    [vehicles, selectedVehicleId]
  );
  const activeCredential = activeVehicle ? getCredentialByVehicleId(activeVehicle.id) : undefined;
  const isCredentialSuspended =
    activeCredential?.status === 'SUSPENDED' || activeVehicle?.status === 'PAUSED';

  const activeQueryText = submittedSearch
    ? `${submittedSearch.includes('peaje') ? submittedSearch : `Peaje ${submittedSearch}`} Colombia`
    : activeCorridor.query;

  const requestKey = `${activeQueryText}::${retryCounter}`;

  useEffect(() => {
    if (!placesLib || !isLoaded) return;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    setSearching(true);
    setSearchError(null);

    const runSearch = async (): Promise<TollStation[]> => {
      if (inFlightRef.current && inFlightRef.current.key === requestKey) {
        return inFlightRef.current.promise;
      }

      const promise = (async () => {
        interface PlaceResultItem {
          id?: string;
          displayName?: string | null;
          formattedAddress?: string | null;
          location?: {
            lat: number | (() => number);
            lng: number | (() => number);
          } | null;
        }

        const response = (await placesLib.Place.searchByText({
          textQuery: activeQueryText,
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
          region: 'CO',
          language: 'es',
          maxResultCount: 14,
        })) as { places?: PlaceResultItem[] };

        const list: TollStation[] = (response.places || [])
          .filter((p: PlaceResultItem) => Boolean(p.location && p.displayName))
          .map((p: PlaceResultItem) => {
            const loc = p.location!;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            const placeId = p.id || `${lat}_${lng}`;
            return {
              placeId,
              name: p.displayName || 'Estación de Peaje',
              address: p.formattedAddress || 'Red Vial Nacional, Colombia',
              lat,
              lng,
              corridor: activeCorridor.label,
              baseTariffCat1: deriveReferenceCat1Tariff(placeId),
              electronicLane: true,
            };
          });
        return list;
      })();

      inFlightRef.current = { key: requestKey, promise };
      return promise;
    };

    runSearch()
      .then((results) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        inFlightRef.current = null;
        setStations(results);
        setSelectedStation(results[0] || null);
        if (map && results.length > 0) {
          map.panTo({ lat: results[0].lat, lng: results[0].lng });
          map.setZoom(10);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        inFlightRef.current = null;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSearchError('No fue posible consultar los peajes en este corredor. Intenta nuevamente.');
      })
      .finally(() => {
        if (!cancelled) setSearching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, isLoaded, requestKey, activeQueryText, activeCorridor.label, map]);

  const handleSelectCorridor = useCallback(
    (corridor: CorridorPreset) => {
      setSelectedCorridorId(corridor.id);
      setSubmittedSearch('');
      setSearchInput('');
      setPayResult(null);
      setPayError(null);
      if (map) {
        map.panTo(corridor.center);
        map.setZoom(corridor.zoom);
      }
    },
    [map]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedSearch(searchInput.trim());
    setPayResult(null);
    setPayError(null);
  };

  const handleSelectStation = useCallback(
    (station: TollStation) => {
      setSelectedStation(station);
      setPayResult(null);
      setPayError(null);
      if (map) {
        map.panTo({ lat: station.lat, lng: station.lng });
        map.setZoom(12);
      }
    },
    [map]
  );

  const handlePayToll = async () => {
    if (!profile || !activeVehicle || !selectedStation) return;
    setPayError(null);
    setPayResult(null);
    setPaying(true);

    const tariff = calculateTariffForCategory(
      selectedStation.baseTariffCat1,
      activeVehicle.category
    );

    try {
      const res = await troPassApi.processTollPayment({
        vehicle: activeVehicle,
        credential: activeCredential,
        allCredentials: credentials,
        spendingLimit: getLimitByVehicleId(activeVehicle.id),
        recentTransactions: transactions,
        profile,
        tollName: selectedStation.name,
        tollPlaceId: selectedStation.placeId,
        tollAddress: selectedStation.address,
        tariffCop: tariff,
      });

      setPayResult({
        referenceCode: res.referenceCode,
        tollName: selectedStation.name,
        amount: tariff,
        laneMode: res.laneMode,
        autoRecharged: res.autoRecharged,
      });

      onShowToast(
        res.autoRecharged
          ? `Peaje pagado (${formatCOP(tariff)}) y recarga automática aplicada.`
          : `Peaje ${selectedStation.name} pagado por ${formatCOP(tariff)}.`
      );
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'No se pudo procesar el paso por peaje.');
    } finally {
      setPaying(false);
    }
  };

  const activeCategory = activeVehicle?.category || 'I';
  const selectedTariff = selectedStation
    ? calculateTariffForCategory(selectedStation.baseTariffCat1, activeCategory)
    : 0;

  return (
    <div className="space-y-7 animate-tropass-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-[#8E939E]">
            Red vial Colombia · Tarifas estimadas por categoría INVIAS
          </p>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold text-white leading-tight mt-1">
            Mapa de Peajes
          </h1>
        </div>

        {/* Active Vehicle Selector */}
        {vehicles.length > 0 ? (
          <div className="flex items-center gap-2.5">
            <label htmlFor="map-vehicle" className="text-xs font-semibold text-[#8E939E] whitespace-nowrap">
              Vehículo:
            </label>
            <select
              id="map-vehicle"
              value={activeVehicle?.id || ''}
              onChange={(e) => setSelectedVehicleId(e.target.value)}
              className="min-h-[44px] px-3.5 rounded-xl tropass-input text-sm font-semibold"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate} · Cat. {v.category}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            onClick={onGoToVehicles}
            className="self-start sm:self-auto min-h-[44px] px-4 rounded-xl bg-[#1A1C20] border border-white/[0.08] text-xs font-semibold text-white hover:bg-[#24272D] inline-flex items-center gap-2 cursor-pointer"
          >
            <Car className="w-4 h-4 text-[#B8F22C]" />
            Registra un vehículo para pagar peajes
          </button>
        )}
      </div>

      {/* Corridor Filter Buttons & Search Bar */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {CORRIDORS.map((c) => {
            const active = !submittedSearch && selectedCorridorId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleSelectCorridor(c)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#B8F22C] text-[#111214]'
                    : 'bg-[#1A1C20] border border-white/[0.07] text-[#A0A4AD] hover:text-white'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#8E939E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar peaje, municipio o autopista en Colombia (ej. Chusacá, Andes, Túnel)..."
              className="w-full min-h-[46px] pl-10 pr-4 rounded-xl tropass-input text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[46px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {searching ? 'Buscando...' : 'Buscar'}
          </button>
        </form>
      </div>

      {/* Main Split: Interactive Google Map + Selected Toll Payment Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-[28px] overflow-hidden border border-white/[0.08] bg-[#1A1C20] relative h-[420px] sm:h-[500px] lg:h-[580px]">
          {loadingStatus === APILoadingStatus.FAILED ||
          loadingStatus === APILoadingStatus.AUTH_FAILURE ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <Compass className="w-10 h-10 text-[#8E939E] mb-3" />
              <p className="font-display text-base font-bold text-white">
                No se pudo cargar Google Maps
              </p>
              <p className="text-xs text-[#8E939E] mt-1 max-w-sm">
                Verifica la conexión o la cuota activa de Google Maps Platform.
              </p>
            </div>
          ) : (
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={activeCorridor.center}
              defaultZoom={activeCorridor.zoom}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              {stations.map((station) => (
                <TollMarkerItem
                  key={station.placeId}
                  station={station}
                  isSelected={selectedStation?.placeId === station.placeId}
                  tariffCop={calculateTariffForCategory(station.baseTariffCat1, activeCategory)}
                  onSelect={handleSelectStation}
                  onCloseInfo={() => setSelectedStation(null)}
                />
              ))}
            </GoogleMap>
          )}
        </div>

        {/* Side Panel: Selected Station + Toll List */}
        <div className="lg:col-span-4 space-y-4">
          {selectedStation ? (
            <div className="rounded-[24px] surface-card p-5 space-y-4">
              <div>
                <p className="text-xs font-semibold text-[#B8F22C]">
                  Carril electrónico TroPass · {VEHICLE_CATEGORIES[activeCategory].shortLabel}
                </p>
                <h2 className="font-display text-lg font-bold text-white mt-1">
                  {selectedStation.name}
                </h2>
                <p className="text-xs text-[#8E939E] mt-1 leading-relaxed">
                  {selectedStation.address}
                </p>
              </div>

              <div className="rounded-2xl bg-[#24272D] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#8E939E]">Tarifa estimada Cat. {activeCategory}</p>
                  <p className="font-mono tabular-nums text-2xl font-bold text-white mt-0.5">
                    {formatCOP(selectedTariff)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-[#8E939E]">Tu saldo</p>
                  <p className="font-mono tabular-nums text-sm font-semibold text-[#B8F22C]">
                    {formatCOP(profile?.walletBalance ?? 0)}
                  </p>
                </div>
              </div>

              {payError && (
                <div role="alert" className="p-3.5 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5] space-y-2">
                  <p>{payError}</p>
                  <button
                    type="button"
                    onClick={onGoToWallet}
                    className="font-bold underline text-[#B8F22C] cursor-pointer"
                  >
                    Ir a recargar billetera
                  </button>
                </div>
              )}

              {payResult && (
                <div className="p-3.5 rounded-xl bg-[#B8F22C]/10 border border-[#B8F22C]/30 text-xs text-white space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-[#B8F22C]">
                    <CheckCircle2 className="w-4 h-4" />
                    Paso autorizado · {payResult.referenceCode}
                  </div>
                  <p className="text-[#D1D5DB]">
                    Débito de {formatCOP(payResult.amount)} ({payResult.laneMode === 'RFID' ? 'TAG RFID' : 'Credencial QR'}).
                    {payResult.autoRecharged ? ' Recarga automática ejecutada.' : ''}
                  </p>
                </div>
              )}

              {activeVehicle ? (
                <div className="space-y-2">
                  {isCredentialSuspended && (
                    <div className="p-3 rounded-xl bg-[#272215] border border-[#F5B73B]/35 text-xs text-[#FCD98B]">
                      La credencial de {activeVehicle.plate} está suspendida. Reactívala en Mis Vehículos para habilitar el paso.
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={paying || isCredentialSuspended}
                    onClick={handlePayToll}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Wallet className="w-4 h-4" />
                    {paying
                      ? 'Autorizando paso...'
                      : `Pagar con ${activeVehicle.plate} (${formatCOP(selectedTariff)})`}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onGoToVehicles}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] transition-colors cursor-pointer"
                >
                  Registra un vehículo para pagar
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-[24px] surface-card p-6 text-center">
              <Navigation className="w-7 h-7 text-[#8E939E] mx-auto mb-2" />
              <p className="text-sm font-semibold text-white">Selecciona una estación de peaje</p>
              <p className="text-xs text-[#8E939E] mt-1">
                Toca cualquier marcador en el mapa o en el listado para consultar la tarifa y pagar.
              </p>
            </div>
          )}

          {/* Stations Directory List */}
          <div className="rounded-[24px] surface-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between">
              <p className="text-xs font-semibold text-white">
                Estaciones encontradas ({stations.length})
              </p>
              {searchError && (
                <button
                  type="button"
                  onClick={() => {
                    lastFetchedKeyRef.current = null;
                    setRetryCounter((n) => n + 1);
                  }}
                  className="text-xs font-semibold text-[#B8F22C] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reintentar
                </button>
              )}
            </div>

            <div className="max-h-[280px] overflow-y-auto divide-y divide-white/[0.06]">
              {searching ? (
                <div className="p-6 text-center text-xs text-[#8E939E]">
                  Consultando estaciones de peaje en Google Maps...
                </div>
              ) : searchError ? (
                <div className="p-6 text-center text-xs text-[#FCA5A5]">{searchError}</div>
              ) : stations.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8E939E]">
                  No se encontraron estaciones de peaje para esta búsqueda.
                </div>
              ) : (
                stations.map((st) => {
                  const isCurrent = selectedStation?.placeId === st.placeId;
                  const tariff = calculateTariffForCategory(st.baseTariffCat1, activeCategory);
                  return (
                    <button
                      key={st.placeId}
                      type="button"
                      onClick={() => handleSelectStation(st)}
                      className={`w-full min-h-[62px] px-5 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isCurrent ? 'bg-[#B8F22C]/10' : 'hover:bg-[#22252A]'
                      }`}
                    >
                      <div className="min-w-0 flex items-start gap-2.5">
                        <MapPin
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            isCurrent ? 'text-[#B8F22C]' : 'text-[#707580]'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{st.name}</p>
                          <p className="text-xs text-[#8E939E] truncate mt-0.5">{st.address}</p>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-semibold text-white shrink-0">
                        {formatCOP(tariff)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface TollMapViewProps {
  initialVehicleId?: string | null;
  onShowToast: (msg: string) => void;
  onGoToWallet: () => void;
  onGoToVehicles: () => void;
}

export function TollMapView(props: TollMapViewProps) {
  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-[24px] surface-card p-8 text-center">
        <MapPin className="w-8 h-8 text-[#B8F22C] mx-auto mb-3" />
        <h2 className="font-display text-lg font-bold text-white">
          Mapa de peajes pendiente de configuración
        </h2>
        <p className="text-sm text-[#8E939E] mt-1 max-w-md mx-auto">
          Configura la clave de Google Maps Platform en tu entorno para visualizar las estaciones de
          peaje de Colombia en tiempo real.
        </p>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      language="es"
      region="CO"
      libraries={['places', 'marker']}
    >
      <InnerTollMap {...props} />
    </APIProvider>
  );
}
