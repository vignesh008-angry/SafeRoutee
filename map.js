/* ==========================================
   SAFEROUTE - SMART SAFE TRAVEL
   GPS + LIVE ROUTE + WEATHER + VOICE
   + JOURNEY SIMULATION
========================================== */

// 1. URL PARAMETERS
const params = new URLSearchParams(window.location.search);

const startLocation = params.get("start") || "Madurai";
const destination = params.get("destination") || "Chennai";
const travelMode = params.get("mode") || "Car";

// 2. MAP INITIALIZATION
const map = L.map("map").setView([9.9252, 78.1198], 13);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19
}).addTo(map);

// 3. GLOBAL VARIABLES
let startMarker = null;
let destinationMarker = null;
let originalRouteLine = null;
let liveRouteLine = null;

let gpsMarker = null;
let accuracyCircle = null;
let watchId = null;

let lastGPSPosition = null;
let lastRoutePosition = null;
let lastRouteUpdate = 0;
let routeUpdateRunning = false;

let routeCoordinates = [];
let routeSteps = [];
let destinationCoords = null;

let journeyTimer = null;
let journeyPoints = [];
let journeyIndex = 0;
let vehicleMarker = null;

let gpsFirstFix = false;

// 4. HTML HELPER
function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
}

// 5. TRAVEL PROFILE
function getTravelProfile() {
    const mode = travelMode.toLowerCase();

    if (mode.includes("bike")) return "bike";
    if (mode.includes("walk")) return "foot";

    return "car";
}

// 6. LOCATION SEARCH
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
        lng: Number(data[0].lon)
    };
}

// 7. DISTANCE CALCULATION
function calculateDistance(a, b) {
    const R = 6371;

    const dLat = (b.lat - a.lat) * Math.PI / 180;
    const dLon = (b.lng - a.lng) * Math.PI / 180;

    const lat1 = a.lat * Math.PI / 180;
    const lat2 = b.lat * Math.PI / 180;

    const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(dLon / 2) ** 2;

    return R * 2 * Math.atan2(
        Math.sqrt(x),
        Math.sqrt(1 - x)
    );
}

// 8. ROUTE CALCULATION
async function calculateRoute(from, to) {
    const profile = getTravelProfile();

    const url =
        `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/` +
        `${from.lng},${from.lat};${to.lng},${to.lat}` +
        "?overview=full&geometries=geojson&steps=true";

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Routing service unavailable.");
    }

    const data = await response.json();

    if (data.code !== "Ok" || !data.routes?.length) {
        throw new Error("Route not available.");
    }

    return data.routes[0];
}

// 9. ROUTE INSTRUCTIONS
function createInstructions(route) {
    if (!route.legs) return [];

    return route.legs.flatMap(leg =>
        (leg.steps || []).map(step => {
            const maneuver = step.maneuver || {};
            const type = maneuver.type || "continue";
            const modifier = maneuver.modifier || "";

            let instruction = type.replaceAll("_", " ");

            if (modifier) {
                instruction += " " + modifier;
            }

            if (step.name) {
                instruction += " onto " + step.name;
            }

            if (type === "arrive") {
                instruction = "You have arrived at your destination.";
            }

            return instruction;
        })
    );
}

// 10. SHOW MAIN ROUTE
async function showRoute() {
    try {
        setText("startName", startLocation);
        setText("destinationName", destination);
        setText("travelMode", travelMode);
        setText("journeyStatus", "Finding your route...");

        const start = await getLocation(startLocation);
        const end = await getLocation(destination);

        destinationCoords = end;

        const route = await calculateRoute(start, end);

        routeCoordinates = route.geometry.coordinates.map(point => [
            point[1],
            point[0]
        ]);

        routeSteps = createInstructions(route);

        if (startMarker) map.removeLayer(startMarker);
        if (destinationMarker) map.removeLayer(destinationMarker);
        if (originalRouteLine) map.removeLayer(originalRouteLine);

        startMarker = L.marker([start.lat, start.lng])
            .addTo(map)
            .bindPopup("Starting Location");

        destinationMarker = L.marker([end.lat, end.lng])
            .addTo(map)
            .bindPopup("Destination");

        originalRouteLine = L.polyline(routeCoordinates, {
            color: "#2563eb",
            weight: 6,
            opacity: 0.9
        }).addTo(map);

        map.fitBounds(originalRouteLine.getBounds(), {
            padding: [40, 40]
        });

        setText("distance", (route.distance / 1000).toFixed(2) + " km");
        setText("duration", Math.round(route.duration / 60) + " minutes");

        journeyPoints = routeCoordinates;
        journeyIndex = 0;

        setText("journeyStatus", "Route ready! Start your journey.");

        getWeather(end);

    } catch (error) {
        console.error("Route error:", error);
        setText("journeyStatus", error.message);
    }
}

// 11. LIVE GPS TRACKING
function trackMyLocation() {
    if (!navigator.geolocation) {
        setText("gpsStatus", "GPS is not supported.");
        return;
    }

    if (!window.isSecureContext) {
        setText("gpsStatus", "GPS requires HTTPS.");
        return;
    }

    if (watchId !== null) {
        setText("gpsStatus", "GPS tracking is already active.");
        return;
    }

    gpsFirstFix = false;
    lastGPSPosition = null;
    lastRoutePosition = null;
    lastRouteUpdate = 0;

    setText("gpsStatus", "Waiting for GPS signal...");

    watchId = navigator.geolocation.watchPosition(

        function(position) {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            const accuracy = position.coords.accuracy;

            const currentPosition = L.latLng(lat, lng);

            lastGPSPosition = currentPosition;

            // CREATE OR MOVE BLUE GPS DOT
            if (!gpsMarker) {
                gpsMarker = L.circleMarker(currentPosition, {
                    radius: 10,
                    color: "#ffffff",
                    weight: 3,
                    fillColor: "#087cff",
                    fillOpacity: 1
                }).addTo(map);

                gpsMarker.bindPopup("Your Live GPS Location");

            } else {
                // IMPORTANT: UPDATE BLUE DOT EVERY GPS FIX
                gpsMarker.setLatLng(currentPosition);
                gpsMarker.redraw();
            }

            // UPDATE ACCURACY CIRCLE
            if (!accuracyCircle) {
                accuracyCircle = L.circle(currentPosition, {
                    radius: accuracy,
                    color: "#087cff",
                    fillColor: "#087cff",
                    fillOpacity: 0.10,
                    weight: 1
                }).addTo(map);

            } else {
                accuracyCircle.setLatLng(currentPosition);
                accuracyCircle.setRadius(accuracy);
            }

            // FIRST GPS FIX: MOVE MAP TO CURRENT LOCATION
            if (!gpsFirstFix) {
                map.setView(currentPosition, 18);
                gpsFirstFix = true;

            } else {
                /*
                  IMPORTANT:
                  Allow the blue dot to move on the map.
                  Only move the map when the dot approaches
                  the edge of the visible map.
                */

                const safeBounds = map.getBounds().pad(-0.15);

                if (!safeBounds.contains(currentPosition)) {
                    map.panTo(currentPosition, {
                        animate: true,
                        duration: 0.5
                    });
                }
            }

            // DISPLAY LIVE COORDINATES
            setText(
                "gpsStatus",
                "GPS ACTIVE | Lat: " + lat.toFixed(6) +
                " | Lng: " + lng.toFixed(6) +
                " | Accuracy: " + Math.round(accuracy) + " m"
            );

            // UPDATE ROUTE WHEN USER MOVES
            checkRouteUpdate(currentPosition);
        },

        function(error) {
            let message = "GPS error.";

            if (error.code === 1) {
                message = "Location permission denied. Allow GPS permission.";
            } else if (error.code === 2) {
                message = "GPS unavailable. Check phone Location.";
            } else if (error.code === 3) {
                message = "GPS timed out. Try again.";
            }

            setText("gpsStatus", message);
            console.error("GPS error:", error);

            if (error.code === 1 || error.code === 2) {
                stopTracking();
            }
        },

        {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 30000
        }
    );
}

// 12. CHECK MOVEMENT AND UPDATE ROUTE
function checkRouteUpdate(currentPosition) {
    if (!destinationCoords || routeUpdateRunning) return;

    const current = {
        lat: currentPosition.lat,
        lng: currentPosition.lng
    };

    const now = Date.now();

    if (lastRoutePosition) {
        const moved = calculateDistance(lastRoutePosition, current);

        if (moved < 0.08) return;
        if (now - lastRouteUpdate < 15000) return;
    }

    lastRoutePosition = current;
    lastRouteUpdate = now;

    updateLiveRoute(current);
}

// 13. LIVE ROUTE UPDATE
async function updateLiveRoute(currentCoords) {
    if (!destinationCoords || routeUpdateRunning) return;

    routeUpdateRunning = true;

    try {
        const route = await calculateRoute(
            currentCoords,
            destinationCoords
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
            opacity: 0.9,
            dashArray: "8, 8"
        }).addTo(map);

    } catch (error) {
        console.error("Live route error:", error);

    } finally {
        routeUpdateRunning = false;
    }
}

// 14. STOP GPS TRACKING
function stopTracking() {
    if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
    }

    setText("gpsStatus", "GPS tracking stopped.");
}

// 15. JOURNEY SIMULATION
function startJourney() {
    if (!journeyPoints.length) {
        setText("journeyStatus", "Route is not ready yet.");
        return;
    }

    if (journeyTimer) return;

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
                fillColor: "#f97316",
                fillOpacity: 1
            }
        ).addTo(map);

        vehicleMarker.bindPopup("Journey Simulation");

    } else {
        vehicleMarker.setLatLng(journeyPoints[journeyIndex]);
    }

    setText("journeyStatus", "Journey simulation started.");

    journeyTimer = setInterval(function() {
        if (journeyIndex < journeyPoints.length - 1) {
            journeyIndex++;
        }

        const point = journeyPoints[journeyIndex];

        vehicleMarker.setLatLng(point);
        map.panTo(point);

        if (journeyIndex >= journeyPoints.length - 1) {
            clearInterval(journeyTimer);
            journeyTimer = null;

            setText("journeyStatus", "Destination reached!");
        }
    }, 500);
}

// 16. PAUSE JOURNEY
function pauseJourney() {
    if (journeyTimer) {
        clearInterval(journeyTimer);
        journeyTimer = null;
    }

    setText("journeyStatus", "Journey simulation paused.");
}

// 17. RESTART JOURNEY
function restartJourney() {
    if (!journeyPoints.length) return;

    if (journeyTimer) {
        clearInterval(journeyTimer);
        journeyTimer = null;
    }

    journeyIndex = 0;

    if (vehicleMarker) {
        vehicleMarker.setLatLng(journeyPoints[0]);
    }

    setText("journeyStatus", "Journey restarted.");

    startJourney();
}

// 18. WEATHER INFORMATION
async function getWeather(coords) {
    try {
        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}` +
            `&longitude=${coords.lng}` +
            "&current=temperature_2m,precipitation,wind_speed_10m,weather_code";

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Weather service unavailable.");
        }

        const data = await response.json();
        const weather = data.current;

        setText("temperature", weather.temperature_2m + " °C");
        setText("condition", getWeatherCondition(weather.weather_code));
        setText("rain", weather.precipitation + " mm");
        setText("wind", weather.wind_speed_10m + " km/h");
        setText("weatherLocation", destination);

    } catch (error) {
        console.error("Weather error:", error);
        setText("condition", "Weather unavailable");
    }
}

// 19. WEATHER CONDITION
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

// 20. VOICE NAVIGATION
function startVoice() {
    if (!("speechSynthesis" in window)) {
        setText("voiceStatus", "Voice is not supported.");
        return;
    }

    if (!routeSteps.length) {
        setText("voiceStatus", "Route instructions not available.");
        return;
    }

    const languageElement = document.getElementById("voiceLanguage");

    const language = languageElement
        ? languageElement.value
        : "en-US";

    window.speechSynthesis.cancel();

    const speech = new SpeechSynthesisUtterance(
        routeSteps.join(". ")
    );

    speech.lang = language;
    speech.rate = 0.9;

    speech.onend = function() {
        setText("voiceStatus", "Voice instructions completed.");
    };

    speech.onerror = function() {
        setText("voiceStatus", "Voice playback error.");
    };

    window.speechSynthesis.speak(speech);

    setText("voiceStatus", "Voice navigation started.");
}

// 21. STOP VOICE
function stopVoice() {
    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }

    setText("voiceStatus", "Voice navigation stopped.");
}

// 22. START MAP
showRoute();

// 23. CLEANUP
window.addEventListener("beforeunload", function() {
    stopTracking();
    stopVoice();

    if (journeyTimer) {
        clearInterval(journeyTimer);
    }
});
