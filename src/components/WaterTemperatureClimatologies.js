import {createElement, useEffect, useId, useState} from "npm:react";
import {createRoot} from "npm:react-dom/client";
import * as d3 from "npm:d3";
import {CitationModal} from "./CitationModal.js";

const DEFAULT_WIDTH = 760;
const DEFAULT_HEIGHT = 360;
const DEFAULT_MARGIN = {top: 24, right: 4, bottom: 42, left: 56};
const ANOMALY_DOMAIN = [-4, 0, 4];
const TEMPERATURE_UNIT_KEY = "caloos-temperature-unit";

function normalizeRows(rows) {
  return rows
    .map((row) => ({
      time: row.time ? new Date(row.time) : null,
      year: toNumber(row.year),
      day_of_year: Number(row.day_of_year),
      current_year_daily_mean: toNumber(row.current_year_daily_mean),
      historical_climatology_mean: toNumber(row.historical_climatology_mean),
      historical_climatology_p10: toNumber(row.historical_climatology_p10),
      historical_climatology_p90: toNumber(row.historical_climatology_p90),
      year_to_date_anomaly: toNumber(row.year_to_date_anomaly)
    }))
    .filter((row) => Number.isFinite(row.day_of_year))
    .sort((a, b) => a.day_of_year - b.day_of_year);
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") return NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function lineOrNull(line, data) {
  const path = line(data);
  return path ?? null;
}

export function WaterTemperatureClimatology({
  rows,
  stationName = "Shore Station",
  stationOptions = null,
  selectedStationKey = null,
  onStationChange = null,
  hoveredDay = null,
  onHoveredDayChange = null,
  stationType = null,
  historicalStartYear = null,
  historicalEndYear = null,
  currentYearDaysExceedingHistoricalMax = null,
  currentYearDaysAtOrBelowHistoricalMin = null,
  currentYearDaysExceedingHistoricalP90 = null,
  citationRecord = null,
  sourceUrl = null,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  margin = DEFAULT_MARGIN
}) {
  const plotId = useId();
  const citationPopupId = `${plotId}-citation`;
  const [temperatureUnit, setTemperatureUnit] = useState(() => {
    try {
      return localStorage.getItem(TEMPERATURE_UNIT_KEY) === "F" ? "F" : "C";
    } catch {
      return "C";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(TEMPERATURE_UNIT_KEY, temperatureUnit);
    } catch {
      // The toggle still works when browser storage is unavailable.
    }
  }, [temperatureUnit]);
  const [internalHoveredDay, setInternalHoveredDay] = useState(null);
  const [isCitationOpen, setIsCitationOpen] = useState(false);
  const activeHoveredDay = hoveredDay ?? internalHoveredDay;
  const normalizedRows = normalizeRows(rows);

  const handleHoveredDayChange = (nextHoveredDay) => {
    if (hoveredDay == null) {
      setInternalHoveredDay(nextHoveredDay);
    }
    onHoveredDayChange?.(nextHoveredDay);
  };

  if (!normalizedRows.length) {
    return createElement(
      "article",
      {className: "climatology-card"},
      createElement("h3", {className: "climatology-card__title"}, stationName),
      createElement("p", {className: "climatology-card__empty"}, "No climatology data available.")
    );
  }

  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const yValues = normalizedRows.flatMap((row) => [
    row.current_year_daily_mean,
    row.historical_climatology_mean,
    row.historical_climatology_p10,
    row.historical_climatology_p90
  ]).filter(Number.isFinite);

  const xScale = d3.scaleLinear()
    .domain([1, 366])
    .range([0, innerWidth]);

  const yExtent = d3.extent(yValues);
  const yPadding = ((yExtent[1] ?? 1) - (yExtent[0] ?? 0)) * 0.12 || 1;
  const displayYScale = d3.scaleLinear()
    .domain([
      toDisplayTemperature((yExtent[0] ?? 0) - yPadding, temperatureUnit),
      toDisplayTemperature((yExtent[1] ?? 1) + yPadding, temperatureUnit)
    ])
    .nice()
    .range([innerHeight, 0]);
  const yScale = (value) => displayYScale(toDisplayTemperature(value, temperatureUnit));

  const line = d3.line()
    .defined((d) => Number.isFinite(d.value))
    .x((d) => xScale(d.day_of_year))
    .y((d) => yScale(d.value));

  const currentYearSeries = normalizedRows.map((row) => ({
    day_of_year: row.day_of_year,
    value: row.current_year_daily_mean
  }));
  const historicalMeanSeries = normalizedRows.map((row) => ({
    day_of_year: row.day_of_year,
    value: row.historical_climatology_mean
  }));
  const historicalP10Series = normalizedRows.map((row) => ({
    day_of_year: row.day_of_year,
    value: row.historical_climatology_p10
  }));
  const historicalP90Series = normalizedRows.map((row) => ({
    day_of_year: row.day_of_year,
    value: row.historical_climatology_p90
  }));
  const area = d3.area()
    .defined((d) =>
      Number.isFinite(d.historical_climatology_p10) &&
      Number.isFinite(d.historical_climatology_p90)
    )
    .x((d) => xScale(d.day_of_year))
    .y0((d) => yScale(d.historical_climatology_p10))
    .y1((d) => yScale(d.historical_climatology_p90));

  const areaPath = area(normalizedRows);
  const anomalyColor = d3.scaleLinear()
    .domain(ANOMALY_DOMAIN)
    .range(["#0b3c8c", "#ffffff", "#8b1e1e"])
    .clamp(true);
  const anomalyArea = d3.area()
    .defined((d) =>
      Number.isFinite(d.current_year_daily_mean) &&
      Number.isFinite(d.historical_climatology_mean) &&
      Number.isFinite(d.year_to_date_anomaly)
    )
    .x((d) => xScale(d.day_of_year))
    .y0((d) => yScale(d.historical_climatology_mean))
    .y1((d) => yScale(d.current_year_daily_mean));
  const dayBandWidth = innerWidth / 366;
  const xTicks = [1, 60, 121, 182, 244, 305, 366];
  const monthLabels = [
    {day: 1, label: "Jan"},
    {day: 60, label: "Mar"},
    {day: 121, label: "May"},
    {day: 182, label: "Jul"},
    {day: 244, label: "Sep"},
    {day: 305, label: "Nov"}
  ];
  const hoveredRow = activeHoveredDay == null
    ? null
    : normalizedRows.find((row) => row.day_of_year === activeHoveredDay) ?? null;
  const tooltipX = hoveredRow ? xScale(hoveredRow.day_of_year) : null;
  const tooltipY = hoveredRow
    ? yScale(firstFiniteValue([
        hoveredRow.current_year_daily_mean,
        hoveredRow.historical_climatology_mean,
        hoveredRow.historical_climatology_p90,
        hoveredRow.historical_climatology_p10
      ]))
    : null;

  return createElement(
    "article",
    {className: "climatology-card"},
    createElement("div", {className: "climatology-card__header"},
      createElement("div", {className: "climatology-card__header-left"},
        createElement("p", {className: "climatology-card__eyebrow"}, "California Coastal Climatology"),
        createElement("div", {className: "climatology-card__selection-controls"},
          stationOptions && onStationChange
            ? createElement(
                "label",
                {className: "climatology-card__station-select-wrap"},
                createElement(
                  "select",
                  {
                    value: selectedStationKey ?? "",
                    onChange: (event) => onStationChange(event.target.value),
                    className: "climatology-card__station-select",
                    "aria-label": "Select station"
                  },
                  buildStationOptionGroups(stationOptions).map((group) =>
                    createElement(
                      "optgroup",
                      {
                        key: group.type,
                        label: group.type
                      },
                      group.stations.map((station) =>
                        createElement(
                          "option",
                          {
                            key: station.key,
                            value: station.key,
                            disabled: station.disabled === true
                          },
                          station.disabled ? `${station.name} (unavailable)` : station.name
                        )
                      )
                    )
                  )
                )
              )
            : createElement("h3", {className: "climatology-card__title"}, stationName),
          createElement("div", {
            className: "climatology-card__unit-toggle",
            role: "group",
            "aria-label": "Temperature units"
          }, ["C", "F"].map((unit) => createElement("button", {
            key: unit,
            type: "button",
            "aria-label": unit === "C" ? "Celsius" : "Fahrenheit",
            "aria-pressed": temperatureUnit === unit,
            onClick: () => setTemperatureUnit(unit)
          }, `°${unit}`)))
        )
      ),
      createElement(
        "div",
        {className: "climatology-card__citation-control"},
        createElement(
          "button",
          {
            type: "button",
            className: "climatology-card__citation-button",
            "aria-label": `View citation for ${stationName}`,
            "aria-controls": citationPopupId,
            "aria-expanded": isCitationOpen,
            title: "View data citation",
            onClick: () => setIsCitationOpen((open) => !open)
          },
          "i"
        )
      )
    ),
    isCitationOpen
      ? createElement(CitationModal, {
          id: citationPopupId,
          stationName,
          citationRecord,
          onClose: () => setIsCitationOpen(false)
        })
      : null,
    createElement(
      "svg",
      {
        viewBox: `0 0 ${width} ${height}`,
        className: "climatology-card__svg",
        role: "img",
        "aria-describedby": `${plotId}-desc`,
        onMouseLeave: () => handleHoveredDayChange(null),
        onMouseMove: (event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const svgX = ((event.clientX - bounds.left) / bounds.width) * width;
          const plotX = svgX - margin.left;

          if (plotX < 0 || plotX > innerWidth) {
            handleHoveredDayChange(null);
            return;
          }

          const day = clampDay(Math.round(xScale.invert(plotX)));
          handleHoveredDayChange(day);
        }
      },
      createElement(
        "desc",
        {id: `${plotId}-desc`},
        "Line chart of historical climatology mean and 90th percentile, climatology minimum and maximum range, and the current year daily mean."
      ),
      createElement("g", {transform: `translate(${margin.left},${margin.top})`},
        createElement(
          "g",
          null,
          displayYScale.ticks(5).map((tick) =>
            createElement(
              "g",
              {key: `y-grid-${tick}`, transform: `translate(0,${displayYScale(tick)})`},
              createElement("line", {
                x1: 0,
                x2: innerWidth,
                y1: 0,
                y2: 0,
                stroke: "#dbe7f3",
                strokeDasharray: "4 6"
              }),
              createElement("text", {
                x: -12,
                y: 4,
                textAnchor: "end",
                fill: "#5b7083",
                fontSize: 11
              }, tick.toFixed(1))
            )
          )
        ),
        createElement(
          "g",
          null,
          xTicks.map((tick) =>
            createElement(
              "line",
              {
                key: `x-grid-${tick}`,
                x1: xScale(tick),
                x2: xScale(tick),
                y1: 0,
                y2: innerHeight,
                stroke: "#eef4f9"
              }
            )
          )
        ),
        areaPath ? createElement("path", {
          d: areaPath,
          fill: "#ffffff",
          opacity: 1
        }) : null,
        ...normalizedRows
          .filter((row) =>
            Number.isFinite(row.current_year_daily_mean) &&
            Number.isFinite(row.historical_climatology_mean) &&
            Number.isFinite(row.year_to_date_anomaly)
          )
          .map((row) =>
            createElement("rect", {
              key: `anomaly-day-${row.day_of_year}`,
              x: xScale(row.day_of_year) - dayBandWidth / 2,
              y: Math.min(
                yScale(row.current_year_daily_mean),
                yScale(row.historical_climatology_mean)
              ),
              width: dayBandWidth + 1,
              height: Math.abs(
                yScale(row.current_year_daily_mean) -
                yScale(row.historical_climatology_mean)
              ),
              rx: 2.5,
              ry: 2.5,
              fill: anomalyColor(row.year_to_date_anomaly),
              opacity: 0.95
            })
          ),
        createElement("path", {
          d: lineOrNull(line, historicalMeanSeries),
          fill: "none",
          stroke: "#111111",
          strokeWidth: 1.5,
          strokeDasharray: "5 5"
        }),
        createElement("path", {
          d: lineOrNull(line, historicalP10Series),
          fill: "none",
          stroke: "#8a94a6",
          strokeWidth: 1.2,
          strokeDasharray: "4 3"
        }),
        createElement("path", {
          d: lineOrNull(line, historicalP90Series),
          fill: "none",
          stroke: "#8a94a6",
          strokeWidth: 1.2,
          strokeDasharray: "4 3"
        }),
        createElement("path", {
          d: lineOrNull(line, currentYearSeries),
          fill: "none",
          stroke: "#111111",
          strokeWidth: 1.8
        }),
        createElement("line", {
          x1: 0,
          x2: innerWidth,
          y1: innerHeight,
          y2: innerHeight,
          stroke: "#7b8ea3"
        }),
        createElement("line", {
          x1: 0,
          x2: 0,
          y1: 0,
          y2: innerHeight,
          stroke: "#7b8ea3"
        }),
        monthLabels.map(({day, label}) =>
          createElement("text", {
            key: label,
            x: xScale(day),
            y: innerHeight + 24,
            textAnchor: "middle",
            fill: "#5b7083",
            fontSize: 11
          }, label)
        ),
        createElement("text", {
          x: innerWidth / 2,
          y: innerHeight + 38,
          textAnchor: "middle",
          fill: "#102a43",
          fontSize: 12,
          fontWeight: 600
        }, "Day of Year"),
        createElement("text", {
          transform: `translate(${-42},${innerHeight / 2}) rotate(-90)`,
          textAnchor: "middle",
          fill: "#102a43",
          fontSize: 12,
          fontWeight: 600
        }, `Water Temperature (°${temperatureUnit})`),
        createElement(
          "foreignObject",
          {
            x: 8,
            y: 8,
            width: Math.min(innerWidth - 16, 190),
            height: 56
          },
          createElement(
            "div",
            {
              xmlns: "http://www.w3.org/1999/xhtml",
              className: "climatology-card__colorbar-overlay"
            },
            createElement(
              "div",
              {className: "climatology-card__colorbar-wrap"},
              createElement("span", {className: "climatology-card__colorbar-label"}, `Temperature anomaly (°${temperatureUnit})`),
              renderColorbar(plotId, anomalyColor),
              createElement("div", {className: "climatology-card__colorbar-ticks"},
                ANOMALY_DOMAIN.map((value) => createElement("span", {key: value},
                  String(temperatureUnit === "F" ? value * 1.8 : value)
                ))
              )
            )
          )
        ),
        createElement(
          "foreignObject",
          {
            x: 8,
            y: innerHeight - 26,
            width: innerWidth - 16,
            height: 20
          },
          createElement(
            "div",
            {
              xmlns: "http://www.w3.org/1999/xhtml",
              className: "climatology-card__legend-overlay"
            },
            createElement("div", {className: "climatology-card__legend"},
              legendItem("#111111", "Historical mean", "dashed"),
              legendItem("#8a94a6", "Historical 10%-90% envelope", "dashed"),
              legendItem("#111111", "Current year"),
            )
          )
        ),
        hoveredRow ? createElement(
          "g",
          null,
          createElement("line", {
            x1: tooltipX,
            x2: tooltipX,
            y1: 0,
            y2: innerHeight,
            stroke: "#102a43",
            strokeDasharray: "4 4",
            opacity: 0.45
          }),
          tooltipDot(tooltipX, yScale(hoveredRow.historical_climatology_p10), "#b6c0cc"),
          tooltipDot(tooltipX, yScale(hoveredRow.historical_climatology_p90), "#b6c0cc"),
          tooltipDot(tooltipX, yScale(hoveredRow.historical_climatology_mean), "#111111"),
          Number.isFinite(hoveredRow.current_year_daily_mean)
            ? tooltipDot(tooltipX, yScale(hoveredRow.current_year_daily_mean), "#111111")
            : null,
          createElement(
            "g",
            {transform: tooltipTransform(tooltipX, tooltipY, innerWidth)},
            createElement("rect", {
              width: 188,
              height: 116,
              rx: 12,
              fill: "#102a43",
              opacity: 0.95
            }),
            createElement("text", {
              x: 12,
              y: 22,
              fill: "#f8fbff",
              fontSize: 12,
              fontWeight: 700
            }, formatTooltipDate(hoveredRow)),
            tooltipText(
              12,
              40,
              "#ffffff",
              `${formatFocusYear(hoveredRow)}: ${formatTemperature(hoveredRow.current_year_daily_mean, temperatureUnit)}`
            ),
            createElement("text", {
              x: 12,
              y: 60,
              fill: "#cbd5e1",
              fontSize: 11,
              fontWeight: 700
            }, "Historical"),
            tooltipText(12, 76, "#ffffff", `Mean: ${formatTemperature(hoveredRow.historical_climatology_mean, temperatureUnit)}`),
            tooltipText(12, 92, "#d1d5db", `90th %: ${formatTemperature(hoveredRow.historical_climatology_p90, temperatureUnit)}`),
            tooltipText(12, 108, "#d1d5db", `10th %: ${formatTemperature(hoveredRow.historical_climatology_p10, temperatureUnit)}`)
          )
        ) : null
      )
    ),
    createElement(
      "div",
      {className: "climatology-card__notes"},
      `The long-term average for ${stationName}, calculated from ${formatYearRange(historicalStartYear, historicalEndYear)}, use observations within five calendar days on either side of each day of the year. These seasonal reference curves are then smoothed using a circular 31-day moving mean. This year to date, ${stationName} has observed ${formatDayCount(currentYearDaysExceedingHistoricalMax)} new maximum daily mean temperatures and ${formatDayCount(currentYearDaysAtOrBelowHistoricalMin)} new minimum daily mean temperatures.`,
      createElement("br"),
      "Source: ",
      sourceUrl
        ? createElement(
            "a",
            {
              href: sourceUrl,
              target: "_blank",
              rel: "noreferrer"
            },
            sourceUrl
          )
        : "Unavailable"
    )
  );
}

function clampDay(day) {
  return Math.max(1, Math.min(366, day));
}

function buildStationOptionGroups(stationOptions) {
  const groups = new Map();
  for (const station of stationOptions) {
    const type = station.type ?? "Other";
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push(station);
  }

  return Array.from(groups.entries())
    .map(([type, stations]) => ({
      type,
      stations: [...stations].sort((a, b) => {
        const latitudeDifference = toSortableLatitude(b.latitude) - toSortableLatitude(a.latitude);
        return latitudeDifference || a.name.localeCompare(b.name);
      })
    }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

function toSortableLatitude(value) {
  return Number.isFinite(Number(value)) ? Number(value) : -Infinity;
}

function firstFiniteValue(values) {
  for (const value of values) {
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function formatValue(value) {
  return Number.isFinite(value) ? d3.format(".2f")(value) : "N/A";
}

function toDisplayTemperature(value, unit) {
  return unit === "F" ? value * 1.8 + 32 : value;
}

function formatTemperature(value, unit) {
  return Number.isFinite(value) ? `${formatValue(toDisplayTemperature(value, unit))} °${unit}` : "N/A";
}

function formatTooltipDate(row) {
  if (Number.isFinite(row.day_of_year)) {
    const referenceDate = d3.utcDay.offset(new Date(Date.UTC(2025, 0, 1)), row.day_of_year - 1);
    return d3.utcFormat("%B %-d")(referenceDate);
  }
  return "Unknown date";
}

function formatFocusYear(row) {
  return Number.isFinite(row.year) ? String(row.year) : "Current year";
}

function formatYearRange(startYear, endYear) {
  return Number.isFinite(startYear) && Number.isFinite(endYear)
    ? `${startYear} - ${endYear}`
    : "Unavailable";
}

function formatDayCount(value) {
  return Number.isFinite(Number(value)) ? String(value) : "N/A";
}

function tooltipTransform(x, y, innerWidth) {
  const tooltipWidth = 188;
  const tooltipHeight = 116;
  const offsetX = x > innerWidth - tooltipWidth - 16 ? -tooltipWidth - 14 : 14;
  const offsetY = y < 110 ? 14 : -tooltipHeight - 14;
  return `translate(${x + offsetX},${y + offsetY})`;
}

function tooltipDot(x, y, color) {
  return createElement("circle", {
    cx: x,
    cy: y,
    r: 4,
    fill: color,
    stroke: "#ffffff",
    strokeWidth: 1.5
  });
}

function tooltipText(x, y, fill, label) {
  return createElement(
    "text",
    {
      x,
      y,
      fill,
      fontSize: 11.5
    },
    label
  );
}

function renderColorbar(plotId, anomalyColor) {
  const gradientId = `${plotId}-anomaly-gradient`;
  const stops = d3.range(0, 1.0001, 0.1).map((t) => {
    const value = -4 + t * 8;
    return createElement("stop", {
      key: value,
      offset: `${t * 100}%`,
      stopColor: anomalyColor(value)
    });
  });

  return createElement(
    "svg",
    {viewBox: "0 0 220 14", className: "climatology-card__colorbar-svg", "aria-hidden": true},
    createElement(
      "defs",
      null,
      createElement("linearGradient", {id: gradientId, x1: "0%", x2: "100%", y1: "0%", y2: "0%"}, ...stops)
    ),
    createElement("rect", {
      x: 0,
      y: 0,
      width: 220,
      height: 14,
      rx: 7,
      fill: `url(#${gradientId})`,
      stroke: "#cbd5e1"
    })
  );
}

function legendItem(color, label, style = "solid") {
  return createElement(
    "div",
    {key: label, className: "climatology-card__legend-item"},
    createElement("span", {
      className: "climatology-card__legend-swatch",
      style: {
        borderTop: `2px ${style === "dashed" ? "dashed" : "solid"} ${color}`
      }
    }),
    createElement("span", null, label)
  );
}

export function renderWaterTemperatureClimatology(rows, options = {}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  root.render(createElement(WaterTemperatureClimatology, {...options, rows}));
  return container;
}

function SelectableWaterTemperatureClimatology({
  stationRowsByKey,
  stationOptions,
  stationCitationsByKey,
  initialStationKey,
  onStationChange,
  parentMessageOrigin = null,
  hoveredDay,
  onHoveredDayChange,
  apiRef,
  width,
  height,
  margin
}) {
  const fallbackKey = stationOptions[0]?.key ?? null;
  const [selectedStationKey, setSelectedStationKey] = useState(initialStationKey ?? fallbackKey);
  const selectedStation = stationOptions.find((station) => station.key === selectedStationKey) ?? stationOptions[0];
  const rows = selectedStation ? stationRowsByKey[selectedStation.key] ?? [] : [];
  const handleStationChange = (nextStationKey) => {
    setSelectedStationKey(nextStationKey);
    onStationChange?.(nextStationKey);
  };

  useEffect(() => {
    if (!parentMessageOrigin) return undefined;

    const handleParentMessage = (event) => {
      if (event.origin !== parentMessageOrigin) return;
      if (event.data?.type !== "caloos:set-site" || typeof event.data.site !== "string") return;

      const requestedSiteName = event.data.site
        .trim()
        .replace(/^["']|["']$/g, "")
        .toLocaleLowerCase();
      const station = stationOptions.find(
        (option) => !option.disabled && option.name.toLocaleLowerCase() === requestedSiteName
      );
      if (station) handleStationChange(station.key);
    };

    window.addEventListener("message", handleParentMessage);
    return () => window.removeEventListener("message", handleParentMessage);
  }, [parentMessageOrigin, stationOptions, handleStationChange]);

  if (apiRef) {
    apiRef.current = {
      setStationKey: handleStationChange
    };
  }

  return createElement(WaterTemperatureClimatology, {
    rows,
    stationName: selectedStation?.name ?? "Station",
    stationOptions,
    selectedStationKey: selectedStation?.key ?? null,
    onStationChange: handleStationChange,
    hoveredDay,
    onHoveredDayChange,
    stationType: selectedStation?.type ?? null,
    historicalStartYear: selectedStation?.historical_climatology_start_year ?? null,
    historicalEndYear: selectedStation?.historical_climatology_end_year ?? null,
    currentYearDaysExceedingHistoricalMax:
      selectedStation?.current_year_days_exceeding_historical_max ?? null,
    currentYearDaysAtOrBelowHistoricalMin:
      selectedStation?.current_year_days_at_or_below_historical_min ?? null,
    currentYearDaysExceedingHistoricalP90:
      selectedStation?.current_year_days_exceeding_historical_p90 ?? null,
    citationRecord: selectedStation ? stationCitationsByKey?.[selectedStation.key] ?? null : null,
    sourceUrl: selectedStation?.source_url ?? null,
    width,
    height,
    margin
  });
}

export function renderSelectableWaterTemperatureClimatology({
  stationRowsByKey,
  stationOptions,
  stationCitationsByKey = {},
  initialStationKey = null,
  onStationChange = null,
  parentMessageOrigin = null,
  hoveredDay = null,
  onHoveredDayChange = null,
  width,
  height,
  margin
}) {
  const container = document.createElement("div");
  const apiRef = {current: null};
  const root = createRoot(container);
  root.render(
      createElement(SelectableWaterTemperatureClimatology, {
        stationRowsByKey,
        stationOptions,
        stationCitationsByKey,
        initialStationKey,
        onStationChange,
        parentMessageOrigin,
        hoveredDay,
        onHoveredDayChange,
        apiRef,
        width,
        height,
        margin
      })
  );
  container.setStationKey = (stationKey) => apiRef.current?.setStationKey?.(stationKey);
  return container;
}
