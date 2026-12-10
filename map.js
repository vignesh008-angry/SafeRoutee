// ==========================================
// SAFEROUTE - SMART SAFE TRAVEL SYSTEM
// Complete map.js
// ==========================================

// MAP VARIABLES
let map;
let originalRouteLine = null;
let liveRouteLine = null;

let startMarker = null;
let destinationMarker = null;

let gpsMarker = null;
let accuracyCircle = null;

let routeSteps = [];
let routePoints = [];

let journeyTimer = null;
let journeyPoints = [];
let journeyIndex = 0;
let vehicleMarker = null;

let watchId = null;
let lastRouteLocation = null;

let currentDestination = null;
let currentMode = "car";


// ==========================================
// GET URL PARAMETERS
// ==========================================

const params = new URLSearchParams(window.location.search);

const startLocation = params.get("start");
const destinationLocation = params.get("destination");
const travelMode = params.get("mode") || "car";


// ==========================================
// INITIALIZE MAP
// ==========================================

map = L.map("map").setView([9.9252, 78.1198], 13);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19
}).addTo(map);


// ==========================================
// TRAVEL MODE
// ==========================================

function getProfile(mode) {
    const value = mode.toLowerCase();

    if (value.includes("bike")) return "bike";
    if (value.includes("walk")) return "foot";

    return "car";
}

currentMode = getProfile(travelMode);


// ==========================================
// GEOCODING
// ==========================================

async function getLocation(place) {

    const url =
        "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" +
        encodeURIComponent(place);

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Location search failed.");
    }

    const data = await response.json();

    if (!data.length) {
        throw new Error("Location not found: " + place);
    }

    return {
        lat: Number(data[0].lat),
        lon: Number(data[0].lon),
        name: data[0].display_name
    };
}


// ==========================================
// DISTANCE CALCULATION
// ==========================================

function calculateDistance(lat1, lon1, lat2, lon2) {

    const R = 6371;

    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;

    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) *
        Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}


// ==========================================
// ROUTE CALCULATION
// ==========================================

async function calculateRoute(from, to) {

    const profile = currentMode;

    const url =
        `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/` +
        `${from.lon},${from.lat};${to.lon},${to.lat}` +
        "?overview=full&geometries=geojson&steps=true";

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Route service unavailable.");
    }

    const data = await response.json();

    if (!data.routes || !data.routes.length) {
        throw new Error("No route found.");
    }

    return data.routes[0];
}


// ==========================================
// DISPLAY ROUTE
// ==========================================

async function showRoute() {

    try {

        if (!startLocation || !destinationLocation) {
            alert("Starting location and destination are required.");
            return;
        }

        document.getElementById("journeyStatus").textContent =
            "Finding your route...";

        const start = await getLocation(startLocation);
        const destination = await getLocation(destinationLocation);

        currentDestination = destination;

        const route = await calculateRoute(start, destination);

        const coordinates = route.geometry.coordinates.map(point => [
            point[1],
            point[0]
        ]);

        routePoints = coordinates;

        // Remove old route markers and lines
        if (originalRouteLine) map.removeLayer(originalRouteLine);
        if (liveRouteLine) map.removeLayer(liveRouteLine);
        if (startMarker) map.removeLayer(startMarker);
        if (destinationMarker) map.removeLayer(destinationMarker);

        // Draw original route
        originalRouteLine = L.polyline(coordinates, {
            color: "#2563eb",
            weight: 6,
            opacity: 0.85
        }).addTo(map);

        // Start marker
        startMarker = L.marker([start.lat, start.lon])
            .addTo(map)
            .bindPopup("📍 Starting Location");

        // Destination marker
        destinationMarker = L.marker([destination.lat, destination.lon])
            .addTo(map)
            .bindPopup("🏁 Destination");

        map.fitBounds(originalRouteLine.getBounds(), {
            padding: [40, 40]
        });

        // Route information
        const distanceKm = (route.distance / 1000).toFixed(2);
        const durationMin = Math.round(route.duration / 60);

        document.getElementById("startName").textContent = startLocation;
        document.getElementById("destinationName").textContent =
            destinationLocation;

        document.getElementById("travelMode").textContent = travelMode;

        document.getElementById("distance").textContent =
            distanceKm + " km";

        document.getElementById("duration").textContent =
            durationMin + " minutes";

        // Voice instruction steps
        routeSteps = [];

        if (route.legs && route.legs[0]) {
            routeSteps = route.legs[0].steps.map(step => {
                return step.maneuver.instruction ||
                    step.name ||
                    "Continue on the route";
            });
        }

        // Reset simulation when a new route is loaded
        resetJourneyState();

        document.getElementById("journeyStatus").textContent =
            "Route ready! Start your journey.";

        // Weather
        getWeather(destination);

    } catch (error) {

        console.error(error);

        document.getElementById("journeyStatus").textContent =
            "Unable to load route.";

        alert(error.message || "Something went wrong while finding the route.");
    }
}


// ==========================================
// WEATHER INFORMATION
// ==========================================

async function getWeather(coords) {

    try {

        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}` +
            `&longitude=${coords.lon}` +
            "&current=temperature_2m,relative_humidity_2m,precipitation," +
            "wind_speed_10m,weather_code";

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Weather service unavailable.");
        }

        const data = await response.json();
        const weather = data.current;

        document.getElementById("temperature").textContent =
            weather.temperature_2m + " °C";

        document.getElementById("condition").textContent =
            getWeatherCondition(weather.weather_code);

        document.getElementById("rain").textContent =
            weather.precipitation + " mm";

        document.getElementById("wind").textContent =
            weather.wind_speed_10m + " km/h";

        document.getElementById("weatherLocation").textContent =
            "Destination Weather";

    } catch (error) {

        console.error("Weather error:", error);

        document.getElementById("condition").textContent =
            "Weather unavailable";
    }
}


function getWeatherCondition(code) {

    if (code === 0) return "Clear Sky";
    if (code <= 3) return "Partly Cloudy";
    if (code <= 48) return "Foggy";
    if (code <= 67) return "Rain";
    if (code <= 77) return "Snow";
    if (code <= 82) return "Rain Showers";
    if (code <= 86) return "Snow Showers";
    if (code >= 95) return "Thunderstorm";

    return "Unknown";
}


// ==========================================
// VOICE NAVIGATION
// ==========================================

function startVoice() {

    if (!("speechSynthesis" in window)) {
        alert("Voice navigation is not supported in this browser.");
        return;
    }

    if (!routeSteps.length) {
        alert("Route instructions are not available.");
        return;
    }

    window.speechSynthesis.cancel();

    const language =
        document.getElementById("voiceLanguage").value;

    const textToSpeak = routeSteps.join(". ");

    const speech = new SpeechSynthesisUtterance(textToSpeak);

    speech.lang = language === "ta" ? "ta-IN" : "en-IN";
    speech.rate = 0.9;

    window.speechSynthesis.speak(speech);

    document.getElementById("voiceStatus").textContent =
        "🔊 Voice navigation started.";
}


function stopVoice() {

    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }

    document.getElementById("voiceStatus").textContent =
        "Voice navigation stopped.";
}


// ==========================================
// LIVE GPS TRACKING
// ==========================================

function trackMyLocation() {

    if (!navigator.geolocation) {
        alert("GPS is not supported by this browser.");
        return;
    }

    if (watchId !== null) {
        return;
    }

    document.getElementById("gpsStatus").textContent =
        "Getting your current location...";

    watchId = navigator.geolocation.watchPosition(

        function (position) {

            const lat = position.coords.latitude;
            const lon = position.coords.longitude;

            const currentCoords = {
                lat: lat,
                lon: lon
            };

            if (!gpsMarker) {

                gpsMarker = L.circleMarker([lat, lon], {
                    radius: 9,
                    color: "#ffffff",
                    weight: 3,
                    fillColor: "#2563eb",
                    fillOpacity: 1
                }).addTo(map);

                gpsMarker.bindPopup("📍 Your Current Location");

            } else {

                gpsMarker.setLatLng([lat, lon]);
            }

            if (!accuracyCircle) {

                accuracyCircle = L.circle([lat, lon], {
                    radius: position.coords.accuracy,
                    color: "#2563eb",
                    fillOpacity: 0.08
                }).addTo(map);

            } else {

                accuracyCircle.setLatLng([lat, lon]);
                accuracyCircle.setRadius(position.coords.accuracy);
            }

            map.panTo([lat, lon]);

            document.getElementById("gpsStatus").textContent =
                "📍 Live GPS tracking active.";

            if (currentDestination) {
                updateLiveRoute(currentCoords);
            }
        },

        function (error) {

            let message = "Unable to get location.";

            if (error.code === 1) {
                message = "Location permission denied.";
            } else if (error.code === 2) {
                message = "Location unavailable.";
            } else if (error.code === 3) {
                message = "Location request timed out.";
            }

            document.getElementById("gpsStatus").textContent = message;

            stopTracking();
        },

        {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 15000
        }
    );
}


// ==========================================
// UPDATE ROUTE FROM CURRENT GPS LOCATION
// ==========================================

async function updateLiveRoute(currentCoords) {

    if (!currentDestination) return;

    if (lastRouteLocation) {

        const moved = calculateDistance(
            lastRouteLocation.lat,
            lastRouteLocation.lon,
            currentCoords.lat,
            currentCoords.lon
        );

        if (moved < 0.05) return;
    }

    lastRouteLocation = currentCoords;

    try {

        const route = await calculateRoute(
            {
                lat: currentCoords.lat,
                lon: currentCoords.lon
            },
            currentDestination
        );

        const points = route.geometry.coordinates.map(point => [
            point[1],
            point[0]
        ]);

        if (liveRouteLine) {
            map.removeLayer(liveRouteLine);
        }

        liveRouteLine = L.polyline(points, {
            color: "#16a34a",
            weight: 5,
            opacity: 0.8,
            dashArray: "8, 8"
        }).addTo(map);

    } catch (error) {

        console.error("Live route error:", error);
    }
}


// ==========================================
// STOP GPS TRACKING
// ==========================================

function stopTracking() {

    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
    }

    document.getElementById("gpsStatus").textContent =
        "GPS tracking stopped.";
}


// ==========================================
// JOURNEY SIMULATION RESET
// ==========================================

function resetJourneyState() {

    if (journeyTimer) {
        clearInterval(journeyTimer);
        journeyTimer = null;
    }

    journeyPoints = [];
    journeyIndex = 0;

    if (vehicleMarker) {
        map.removeLayer(vehicleMarker);
        vehicleMarker = null;
    }
}


// ==========================================
// START / RESUME JOURNEY
// ==========================================

function startJourney() {

    if (!originalRouteLine) {
        alert("Route is not ready yet!");
        return;
    }

    if (journeyTimer) return;

    if (journeyPoints.length === 0) {
        journeyPoints = originalRouteLine.getLatLngs();
        journeyIndex = 0;
    }

    if (journeyPoints.length < 2) {
        alert("Route points unavailable!");
        return;
    }

    if (journeyIndex >= journeyPoints.length - 1) {
        journeyIndex = 0;
    }

    if (!vehicleMarker) {

        vehicleMarker = L.circleMarker(
            journeyPoints[journeyIndex],
            {
                radius: 10,
                color: "#ffffff",
                weight: 3,
                fillColor: "#2563eb",
                fillOpacity: 1
            }
        ).addTo(map);

        vehicleMarker.bindPopup("🚗 Your Vehicle");
    }

    vehicleMarker.setLatLng(journeyPoints[journeyIndex]);

    map.setView(journeyPoints[journeyIndex], 16);

    document.getElementById("journeyStatus").textContent =
        "🚗 Journey started / resumed!";

    journeyTimer = setInterval(function () {

        if (journeyIndex < journeyPoints.length - 1) {
            journeyIndex++;
        }

        const point = journeyPoints[journeyIndex];

        vehicleMarker.setLatLng(point);
        map.panTo(point);

        if (journeyIndex >= journeyPoints.length - 1) {

            clearInterval(journeyTimer);
            journeyTimer = null;

            document.getElementById("journeyStatus").textContent =
                "🏁 Destination reached!";
        }

    }, 200);
}


// ==========================================
// PAUSE JOURNEY
// ==========================================

function pauseJourney() {

    if (journeyTimer) {
        clearInterval(journeyTimer);
        journeyTimer = null;
    }

    document.getElementById("journeyStatus").textContent =
        "⏸ Journey paused.";
}


// ==========================================
// RESTART JOURNEY
// ==========================================

function restartJourney() {

    if (!originalRouteLine) {
        alert("Route is not ready yet!");
        return;
    }

    if (journeyTimer) {
        clearInterval(journeyTimer);
        journeyTimer = null;
    }

    journeyPoints = originalRouteLine.getLatLngs();
    journeyIndex = 0;

    if (vehicleMarker) {
        vehicleMarker.setLatLng(journeyPoints[0]);
    }

    document.getElementById("journeyStatus").textContent =
        "↻ Journey restarted!";

    startJourney();
}


// ==========================================
// PAGE LOAD
// ==========================================

showRoute();


// ==========================================
// PAGE CLOSE CLEANUP
// ==========================================

window.addEventListener("beforeunload", function () {

    stopTracking();
    stopVoice();

    if (journeyTimer) {
        clearInterval(journeyTimer);
    }
});