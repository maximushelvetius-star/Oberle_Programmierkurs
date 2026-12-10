"use strict";

// Alle Funktionen laufen im Browser. Es werden keine API-Keys benötigt.
const LAT = 47.3769;
const LON = 8.5417;
const WINT_LAT = 47.4988;
const WINT_LON = 8.7237;
const STATIONS_URL = "https://data.geo.admin.ch/ch.bfe.ladestellen-elektromobilitaet/data/ch.bfe.ladestellen-elektromobilitaet.json";
let stationPromise;
let map;
let markers;
let locationMarker;
let weatherChart;
let lastWeatherData;
let lastStations = [];

async function fetchJSON(url, timeout = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(response.status === 429
      ? "Zu viele Anfragen. Bitte etwas warten und erneut versuchen."
      : `Der Datendienst antwortet mit HTTP ${response.status}. Bitte später erneut versuchen.`);
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Die Anfrage hat zu lange gedauert. Bitte erneut versuchen.");
    if (error instanceof TypeError) throw new Error("Der Datendienst ist nicht erreichbar. Bitte Internetverbindung prüfen.");
    throw error;
  } finally { clearTimeout(timer); }
}

function status(feature, message, isError = false) {
  $(`#${feature}-status`).text(message).toggleClass("text-danger", isError);
}

// Gemeinsamer Ladezustand: verhindert doppelte Klicks und fängt Fehler sichtbar ab.
async function run(feature, buttons, action) {
  const controls = $(buttons);
  controls.prop("disabled", true);
  $(`#${feature}-ausgabe`).attr("aria-busy", "true");
  $(`#${feature}-ausgabe`).closest(".card").addClass("is-loading");
  status(feature, "Daten werden geladen …");
  try {
    await action();
    const output = document.getElementById(`${feature}-ausgabe`);
    if (output && !motionIsReduced()) {
      output.animate([{ opacity: .4, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 450, easing: "ease-out" });
    }
  }
  catch (error) {
    status(feature, error.message || "Die Daten konnten nicht geladen werden.", true);
    if (feature === "wetter" && !lastWeatherData) $("#wetter-chart").empty().append($("<div>", { class: "chart-loading" }).text("Prognose nicht erreichbar. Bitte oben auf Wetter aktualisieren klicken."));
  }
  finally {
    controls.prop("disabled", false);
    $(`#${feature}-ausgabe`).closest(".card").removeClass("is-loading");
    $(`#${feature}-ausgabe`).attr("aria-busy", "false");
  }
}

function number(value, digits = 1) {
  return Number.isFinite(value) ? new Intl.NumberFormat("de-CH", { maximumFractionDigits: digits }).format(value) : "—";
}

async function loadCat() {
  const data = await fetchJSON("https://api.thecatapi.com/v1/images/search");
  const url = data?.[0]?.url;
  if (!url || new URL(url).protocol !== "https:") throw new Error("Die API hat kein gültiges Katzenbild geliefert.");
  const image = new Image();
  image.alt = "Zufälliges Katzenbild von The Cat API";
  image.className = "cat-image";
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { image.src = ""; reject(new Error("Das Katzenbild konnte nicht rechtzeitig geladen werden.")); }, 20000);
    image.onload = () => { clearTimeout(timer); resolve(); };
    image.onerror = () => { clearTimeout(timer); reject(new Error("Das Katzenbild konnte nicht geladen werden. Bitte erneut versuchen.")); };
    image.src = url;
  });
  $("#katze-ausgabe").empty().append(image);
  status("katze", "Neue Katze geladen · The Cat API");
}

async function loadBitcoin() {
  const data = await fetchJSON("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,chf&include_last_updated_at=true");
  if (![data?.bitcoin?.usd, data?.bitcoin?.chf].every(Number.isFinite)) throw new Error("Die API hat keine gültigen Bitcoin-Preise geliefert.");
  const list = $("<dl>", { class: "price-list mb-0 w-100" });
  for (const currency of ["USD", "CHF"]) {
    list.append($("<dt>").text(`1 BTC in ${currency}`), $("<dd>", { class: "fs-2 fw-semibold mb-3" }).text(
      new Intl.NumberFormat("de-CH", { style: "currency", currency }).format(data.bitcoin[currency.toLowerCase()])
    ));
  }
  $("#bitcoin-ausgabe").empty().append(list);
  const updated = data.bitcoin.last_updated_at ? new Date(data.bitcoin.last_updated_at * 1000) : new Date();
  status("bitcoin", `CoinGecko · Datenstand ${updated.toLocaleString("de-CH", { timeZone: "Europe/Zurich" })} (Zürich) · Preise können verzögert sein.`);
}

function weatherLabel(code) {
  if (code === 0) return "Klar";
  if (code <= 3) return "Teilweise bewölkt bis bedeckt";
  if (code <= 48) return "Nebel";
  if (code <= 67) return "Nieselregen oder Regen";
  if (code <= 77) return "Schnee";
  if (code <= 82) return "Regenschauer";
  if (code <= 86) return "Schneeschauer";
  return "Gewitter";
}

async function loadWeather() {
  const params = new URLSearchParams({ latitude: LAT, longitude: LON,
    current: "temperature_2m,weather_code", daily: "temperature_2m_max,temperature_2m_min,precipitation_sum",
    hourly: "temperature_2m,precipitation", forecast_days: 5, timezone: "Europe/Zurich" });
  const data = await fetchJSON(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!data.daily?.time?.length || !data.current) throw new Error("Die API hat keine Wetterdaten geliefert.");
  const values = [["Aktuell", `${number(data.current.temperature_2m)} °C`], ["Maximum heute", `${number(data.daily.temperature_2m_max[0])} °C`],
    ["Minimum heute", `${number(data.daily.temperature_2m_min[0])} °C`], ["Niederschlag heute", `${number(data.daily.precipitation_sum[0])} mm`]];
  const row = $("<dl>", { class: "row w-100 mb-0 g-3" });
  values.forEach(([label, value]) => row.append($("<div>", { class: "col-6 col-md-3" }).append($("<dt>", { class: "small fw-normal" }).text(label), $("<dd>", { class: "fs-3 fw-semibold mb-0" }).text(value))));
  $("#wetter-ausgabe").empty().append(row);
  status("wetter", `${weatherLabel(data.current.weather_code)} · Zürich · ${data.current.time.replace("T", " ")} (Europe/Zurich) · Open-Meteo`);
  if (!data.hourly?.time?.length || !Array.isArray(data.hourly.temperature_2m) || !Array.isArray(data.hourly.precipitation)) throw new Error("Die stündlichen Prognosewerte fehlen. Bitte erneut laden.");
  lastWeatherData = data;
  renderForecastSummary(data);
  renderWeatherChart(data);
}

function renderForecastSummary(data) {
  const container = $("#forecast-summary").empty();
  data.daily.time.forEach((date, index) => {
    const label = new Intl.DateTimeFormat("de-CH", { weekday: "short", day: "2-digit", timeZone: "Europe/Zurich" }).format(new Date(date + "T12:00:00+01:00"));
    container.append($("<div>", { class: "forecast-day" }).append(
      $("<strong>").text(label),
      $("<span>", { class: "forecast-temp" }).text(number(data.daily.temperature_2m_max[index], 0) + "° / " + number(data.daily.temperature_2m_min[index], 0) + "°"),
      $("<small>").text(number(data.daily.precipitation_sum[index]) + " mm Regen")
    ));
  });
}

function renderWeatherChart(data) {
  const container = document.getElementById("wetter-chart");
  container.hidden = false;
  if (!window.Highcharts) {
    $(container).empty().append($("<p>", { class: "chart-loading" }).text("Die Diagrammbibliothek fehlt. Die Fünftageswerte findest du in den Tageskarten darunter."));
    status("wetter", "Wetterdaten geladen, aber Highcharts fehlt. Bitte den vollständigen Projektordner inklusive vendor verwenden.", true);
    return;
  }
  weatherChart?.destroy();
  const dark = document.documentElement.getAttribute("data-bs-theme") !== "light";
  const text = dark ? "#a6a6bb" : "#68667a";
  const grid = dark ? "#ffffff09" : "#1c19350c";
  const purple = dark ? "#b4a4ff" : "#8062c9";
  const rain = dark ? "#c1fb77" : "#79a640";
  const reduce = motionIsReduced();
  weatherChart = Highcharts.chart("wetter-chart", {
    chart: { backgroundColor: "transparent", height: 330, reflow: true, style: { fontFamily: "inherit" }, animation: !reduce, spacing: [18, 5, 8, 5] },
    title: { text: null },
    accessibility: { description: "Stündliche Temperatur und Niederschlag für Zürich während fünf Tagen. Die Tageszusammenfassung steht direkt unter dem Diagramm." },
    xAxis: { categories: data.hourly.time.map(t => t.slice(8, 10) + "." + t.slice(5, 7) + ". " + t.slice(11)), tickInterval: 24, lineColor: grid, tickLength: 0, labels: { style: { color: text, fontSize: "10px" }, formatter: function () { return this.value.slice(0, 6); } }, crosshair: { color: dark ? "#ffffff08" : "#00000005" } },
    yAxis: [ { title: { text: "°C", rotation: 0, align: "high", style: { color: purple } }, gridLineColor: grid, labels: { style: { color: text, fontSize: "10px" } } }, { title: { text: "mm", rotation: 0, align: "high", style: { color: rain } }, min: 0, opposite: true, gridLineWidth: 0, labels: { style: { color: text, fontSize: "10px" } } } ],
    legend: { enabled: false },
    tooltip: { shared: true, backgroundColor: dark ? "#232333" : "#ffffff", borderColor: dark ? "#424154" : "#d9d6e7", borderRadius: 12, style: { color: dark ? "#f4f1ff" : "#242135" }, valueDecimals: 1 },
    plotOptions: { series: { animation: reduce ? false : { duration: 1100 }, marker: { enabled: false } }, column: { borderWidth: 0, borderRadius: 2, pointPadding: .1, groupPadding: .05 } },
    series: [{ type: "areaspline", name: "Temperatur", color: purple, lineWidth: 3, zIndex: 2, fillColor: { linearGradient: { x1: 0, y1: 0, x2: 0, y2: 1 }, stops: [[0, dark ? "#b4a4ff35" : "#8062c935"], [1, "#b4a4ff00"]] }, data: data.hourly.temperature_2m, tooltip: { valueSuffix: " °C" } },
      { type: "column", name: "Niederschlag", yAxis: 1, color: rain, opacity: .65, data: data.hourly.precipitation, tooltip: { valueSuffix: " mm" } }],
    credits: { text: "Open-Meteo · Highcharts", href: "https://open-meteo.com/", style: { color: text, fontSize: "8px" } },
    responsive: { rules: [{ condition: { maxWidth: 500 }, chartOptions: { chart: { height: 290 }, xAxis: { labels: { style: { fontSize: "9px" } } } } }] }
  });
  requestAnimationFrame(() => weatherChart?.reflow());
}

// Haversine: Luftlinienentfernung zwischen zwei WGS84-Koordinaten in km.
function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = value => value * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function normalizeStations(data) {
  if (!Array.isArray(data.EVSEData)) throw new Error("Das Format der Ladestellen-Daten wurde geändert.");
  const unique = new Map();
  for (const provider of data.EVSEData) {
    for (const record of provider.EVSEDataRecord || []) {
      const [lat, lon] = String(record.GeoCoordinates?.Google || "").trim().split(/[\s,]+/).map(Number);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 45 || lat > 48.5 || lon < 5 || lon > 11) continue;
      const address = record.Address || {};
      const names = Array.isArray(record.ChargingStationNames) ? record.ChargingStationNames : [record.ChargingStationNames].filter(Boolean);
      const name = names.find(n => n.lang === "de")?.value || names[0]?.value || "Ladestation";
      // Ein Standort kann mehrere EVSE/Ladepunkte haben. In der Liste erscheint er einmal.
      const street = String(address.Street || "").trim().toLowerCase();
      const key = street && address.PostalCode ? `${address.PostalCode}|${street}` : `${lat.toFixed(5)}|${lon.toFixed(5)}`;
      const power = Math.max(0, ...(record.ChargingFacilities || []).map(f => Number(f.power) || 0));
      if (!unique.has(key)) unique.set(key, { key, lat, lon, name, address: [address.Street, [address.PostalCode, address.City].filter(Boolean).join(" ")].filter(Boolean).join(", "), power, points: 1, accessibility: record.Accessibility || "Nicht angegeben" });
      else { const station = unique.get(key); station.points++; station.power = Math.max(station.power, power); }
    }
  }
  return [...unique.values()];
}

async function getStations() {
  // Gleichzeitige Anfragen teilen sich denselben Download; Fehler erlauben einen neuen Versuch.
  if (!stationPromise) stationPromise = fetchJSON(STATIONS_URL, 60000).then(normalizeStations).catch(error => { stationPromise = undefined; throw error; });
  return stationPromise;
}

async function searchStations(lat, lon, label) {
  const stations = await getStations();
  lastStations = stations.map(s => ({ ...s, distance: distanceKm(lat, lon, s.lat, s.lon) })).sort((a, b) => a.distance - b.distance).slice(0, 5);
  if (!lastStations.length) throw new Error("Keine Ladestationen gefunden.");
  const list = $("<ol>", { class: "station-list list-unstyled mb-0" });
  lastStations.forEach((station, index) => {
    const button = $("<button>", { type: "button", class: "station-button text-start w-100", "aria-label": `${station.name}, ${number(station.distance, 2)} Kilometer, auf Karte anzeigen` });
    button.append($("<span>", { class: "d-block fw-semibold" }).text(`${index + 1}. ${station.name}`), $("<span>", { class: "d-block small text-body-secondary mt-1" }).text(station.address),
      $("<span>", { class: "d-block small mt-2 text-primary" }).text(`${number(station.distance, 2)} km · bis ${number(station.power)} kW · ${station.points} ${station.points === 1 ? "Ladepunkt" : "Ladepunkte"} → Karte`),
      $("<span>", { class: "d-block small text-body-secondary mt-1" }).text(`Zugang laut Anbieter: ${station.accessibility}`));
    button.on("click", () => run("karte", "#karte-laden, #ort-suchen", async () => {
      showMap(station.lat, station.lon, station.name, 16);
      renderStationMarkers(station.key);
      document.getElementById("kartenbereich").scrollIntoView({ behavior: motionIsReduced() ? "instant" : "smooth", block: "start" });
      document.getElementById("karte-ausgabe").focus({ preventScroll: true });
      status("karte", `${station.name} · ${station.address}`);
    }));
    list.append($("<li>").append(button));
  });
  $("#ladestationen-ausgabe").empty().append(list);
  status("ladestationen", `Fünf nächste Standorte ab ${label} · Luftlinie · BFE · abgerufen ${new Date().toLocaleTimeString("de-CH", { timeZone: "Europe/Zurich" })} (Zürich). Keine Live-Belegung.`);
  if (map) renderStationMarkers();
}

function cleanLabel(html) { return new DOMParser().parseFromString(String(html), "text/html").body.textContent || ""; }

async function findLocations(query, origin) {
  const params = new URLSearchParams({ searchText: query, type: "locations", origins: origin, sr: "4326", limit: "5", lang: "de" });
  const data = await fetchJSON(`https://api3.geo.admin.ch/rest/services/ech/SearchServer?${params}`);
  const results = (data.results || []).map(r => ({ lat: Number(r.attrs.lat), lon: Number(r.attrs.lon), label: cleanLabel(r.attrs.label) }))
    .filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  if (!results.length) throw new Error("Kein passender Ort in der Schweiz gefunden. Bitte Eingabe prüfen.");
  return results;
}

async function searchByPostcode() {
  const postcode = $("#plz").val().trim();
  if (!/^\d{4}$/.test(postcode)) throw new Error("Bitte eine vierstellige Schweizer PLZ eingeben.");
  const locations = await findLocations(postcode, "zipcode");
  const exact = locations.find(r => r.label.startsWith(postcode));
  if (!exact) throw new Error("Diese PLZ wurde nicht gefunden.");
  await searchStations(exact.lat, exact.lon, exact.label);
}

function ensureMap() {
  if (!window.L) throw new Error("Leaflet konnte nicht geladen werden. Bitte Internetverbindung prüfen und Seite neu laden.");
  if (map) return;
  $("#karte-ausgabe").empty().attr({ tabindex: "-1", "aria-label": "Interaktive Karte der Schweiz" });
  map = L.map("karte-ausgabe", { scrollWheelZoom: false }).setView([WINT_LAT, WINT_LON], 13);
  const tiles = L.tileLayer("https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg", {
    maxZoom: 18, attribution: '&copy; <a href="https://www.swisstopo.admin.ch/">swisstopo</a>', bounds: [[45.7, 5.9], [47.9, 10.6]]
  }).addTo(map);
  tiles.on("tileerror", () => status("karte", "Kartenkacheln konnten nicht geladen werden. Bitte Verbindung prüfen oder Karte neu aufrufen.", true));
  markers = L.layerGroup().addTo(map);
  renderStationMarkers();
}

function showMap(lat, lon, label, zoom = 13) {
  ensureMap();
  if (motionIsReduced()) map.setView([lat, lon], zoom);
  else map.flyTo([lat, lon], zoom, { duration: 1.2 });
  if (locationMarker) map.removeLayer(locationMarker);
  const popup = $("<div>").text(label)[0];
  locationMarker = L.marker([lat, lon]).addTo(map).bindPopup(popup).openPopup();
  requestAnimationFrame(() => map.invalidateSize());
}

function renderStationMarkers(selectedKey) {
  if (!map) return;
  markers.clearLayers();
  lastStations.forEach(station => {
    const popup = $("<div>").append($("<strong>").text(station.name), $("<div>").text(station.address), $("<div>").text(`Bis ${number(station.power)} kW`))[0];
    const marker = L.circleMarker([station.lat, station.lon], { radius: 9, color: "#8770cc", fillColor: "#a99aff", fillOpacity: 0.85 }).bindPopup(popup).addTo(markers);
    if (station.key === selectedKey) marker.openPopup();
  });
}

async function searchByPlace() {
  const query = $("#ort").val().trim();
  if (query.length < 2) throw new Error("Bitte mindestens zwei Zeichen für den Ort eingeben.");
  const locations = await findLocations(query, "gg25,gazetteer");
  const container = $("#ort-treffer").empty();
  // Mehrdeutige Namen: mehrere Treffer zur bewussten Auswahl anbieten.
  locations.forEach(result => container.append($("<button>", { type: "button", class: "btn btn-sm btn-outline-secondary me-2 mb-2" }).text(result.label).on("click", () => run("karte", "#karte-laden, #ort-suchen", async () => {
    showMap(result.lat, result.lon, result.label); status("karte", result.label);
  }))));
  showMap(locations[0].lat, locations[0].lon, locations[0].label);
  status("karte", `${locations[0].label} · ${locations.length} Treffer. Bei Bedarf anderen Treffer auswählen.`);
}

if (!window.jQuery) document.getElementById("dependency-error").hidden = false;
else $(function () {
  $("#katze-laden").on("click", () => run("katze", "#katze-laden", loadCat));
  $("#bitcoin-laden").on("click", () => run("bitcoin", "#bitcoin-laden", loadBitcoin));
  $("#wetter-laden").on("click", () => run("wetter", "#wetter-laden", loadWeather));
  $("#ladestationen-laden").on("click", () => run("ladestationen", "#ladestationen-laden, #plz-suchen", () => searchStations(WINT_LAT, WINT_LON, "Winterthur")));
  $("#plz-form").on("submit", event => { event.preventDefault(); run("ladestationen", "#ladestationen-laden, #plz-suchen", searchByPostcode); });
  $("#karte-laden").on("click", () => run("karte", "#karte-laden, #ort-suchen", async () => {
    $("#ort-treffer").empty(); showMap(WINT_LAT, WINT_LON, "Winterthur"); status("karte", "Winterthur · Kartendaten: swisstopo");
  }));
  $("#ort-form").on("submit", event => { event.preventDefault(); run("karte", "#karte-laden, #ort-suchen", searchByPlace); });
  initMotion();
  // Die Prognose ist beim Öffnen direkt sichtbar; der Button lädt sie erneut.
  run("wetter", "#wetter-laden", loadWeather);
  // Zusatzfeature: Theme lokal merken, ohne Backend oder Benutzerkonto.
  function setTheme(dark) {
    $("html").attr("data-bs-theme", dark ? "dark" : "light");
    $("#theme-toggle").attr("aria-pressed", String(dark)).text(dark ? "☀ Hellmodus" : "☾ Dunkelmodus");
    if (lastWeatherData) renderWeatherChart(lastWeatherData);
  }
  try { setTheme(localStorage.getItem("alltag-theme") !== "light"); } catch { setTheme(true); }
  $("#theme-toggle").on("click", () => {
    const dark = $("html").attr("data-bs-theme") !== "dark"; setTheme(dark);
    try { localStorage.setItem("alltag-theme", dark ? "dark" : "light"); } catch { /* Private Browser erlauben eventuell keinen Speicher. */ }
  });
});

