```js
import {DuckDBClient} from "npm:@observablehq/duckdb";
//import {renderENSOAlertCard} from "./components/ENSOAlertCard.js";
import {renderLoadingSpinner} from "./components/LoadingSpinner.js";
import {renderMHWMap} from "./components/MHW-Map.js";
import {renderSelectableWaterTemperatureClimatology} from "./components/WaterTemperatureClimatologies.js";

const page = document.createElement("div");
page.className = "dashboard-page dashboard-page--loading";
const loadingSpinner = renderLoadingSpinner({label: "Loading dashboard data"});
page.append(loadingSpinner);
display(page);

const [ensoAlertStatus, maplibreWorkerUrl, shoreStationManifest, shoreStationRows, stationCitations] = await Promise.all([
  FileAttachment("data/ENSO_alert_status.json").json(),
  FileAttachment("data/maplibre-gl-worker.bundle.js").url(),
  FileAttachment("data/shore_station_anomaly/manifest.json").json(),
  loadShoreStationRows(),
  FileAttachment("data/station_citations.json").json()
]);

async function loadShoreStationRows() {
  // Fetch the whole file before registering it: DuckDB's HTTP range reads can
  // fail on cached reloads with "TProtocolException: Invalid data" (wasm #1658).
  const file = FileAttachment("data/shore_station_anomaly/shore_station_climatology.parquet");
  const blob = await file.blob();
  const url = URL.createObjectURL(blob);
  try {
    // A blob URL makes DuckDBClient register the bytes with registerFileBuffer
    // instead of letting DuckDB fetch the remote URL itself.
    const db = await DuckDBClient.of({
      shore_station_climatology: {
        name: file.name,
        mimeType: file.mimeType,
        size: blob.size,
        url: async () => url,
        arrayBuffer: () => blob.arrayBuffer()
      }
    });
    const rows = await db.sql`SELECT
      station_key, time, year, day_of_year, current_year_daily_mean,
      historical_climatology_mean, historical_climatology_p10,
      historical_climatology_p90, year_to_date_anomaly
      FROM shore_station_climatology`;
    return Array.from(rows, (row) => ({...row}));
  } finally {
    URL.revokeObjectURL(url);
  }
}
//const ensoAlertCard = renderENSOAlertCard(ensoAlertStatus);
const shoreStationRowsByKey = Object.groupBy(shoreStationRows, (row) => row.station_key);
const shoreStationOptions = [
  ...shoreStationManifest.stations.map((station) => ({
    key: station.station_key,
    name: station.name,
    type: station.type,
    disabled: false,
    latitude: station.latitude,
    source_url: station.source_url,
    historical_climatology_start_year: station.historical_climatology_start_year,
    historical_climatology_end_year: station.historical_climatology_end_year,
    current_year_days_exceeding_historical_max: station.current_year_days_exceeding_historical_max,
    current_year_days_at_or_below_historical_min: station.current_year_days_at_or_below_historical_min,
    current_year_days_exceeding_historical_p90: station.current_year_days_exceeding_historical_p90
  })),
  ...(shoreStationManifest.failed_stations ?? []).map((station) => ({
    key: station.station_key,
    name: station.name,
    type: station.type,
    disabled: true
  }))
].filter((station) => station.disabled || shoreStationRowsByKey[station.key]?.length);
const requestedSiteName = (new URLSearchParams(location.search).get("site") ?? "")
  .trim()
  .replace(/^["']|["']$/g, "")
  .toLocaleLowerCase();
const initialStationKey = shoreStationOptions.find(
  (station) => !station.disabled && station.name.toLocaleLowerCase() === requestedSiteName
)?.key ?? shoreStationOptions.find((station) => !station.disabled)?.key ?? null;
const parentMessageOrigin = "https://enso.caloos.org";
const stationMap = renderMHWMap({
  title: "Observations Map",
  stations: shoreStationManifest.stations,
  initialStationKey,
  workerUrl: maplibreWorkerUrl,
  onStationSelect: (stationKey) => {
    shoreStationClimatologyPlot.setStationKey?.(stationKey);
  }
});
const shoreStationClimatologyPlot = renderSelectableWaterTemperatureClimatology({
  stationRowsByKey: shoreStationRowsByKey,
  stationOptions: shoreStationOptions,
  stationCitationsByKey: stationCitations.citations,
  initialStationKey,
  parentMessageOrigin,
  onStationChange: (stationKey) => {
    stationMap.flyToStation?.(stationKey);
    const station = shoreStationOptions.find((option) => option.key === stationKey);
    if (station) {
      const url = new URL(location.href);
      url.searchParams.set("site", station.name);
      history.replaceState({}, "", url);
    }
  }
});

// const cardPane = document.createElement("div");
// cardPane.className = "dashboard-card-pane";
// cardPane.append(ensoAlertCard);

const mapPane = document.createElement("div");
mapPane.className = "dashboard-map-pane";
mapPane.append(stationMap);

const plotPane = document.createElement("div");
plotPane.className = "dashboard-plot-pane";
plotPane.append(shoreStationClimatologyPlot);

page.classList.remove("dashboard-page--loading");
loadingSpinner.dispose?.();
page.replaceChildren(mapPane, plotPane);
```
