// Metroville Transit Network - Core Logic & Telemetry Simulation
document.addEventListener('DOMContentLoaded', () => {
  // Initialize SPA navigation
  setupNavigation();

  // Initialize transit data
  initTransitNetwork();

  // Initialize Map
  initMap();

  // Start Simulation Loop
  startSimulation();

  // Setup UI Event Listeners
  setupEventListeners();

  // Initial dashboard update
  updateDashboardMetrics();
});

/* ==========================================
   1. TRANSIT NETWORK CONFIGURATION & STATE
   ========================================== */
let stops = {};
let routes = {};
let buses = [];
let networkGraph = {}; // Graph structure for Dijkstra: { stopId: { neighborStopId: { routeId: '...', baseWeight: 10 } } }
let map = null;
let stopMarkers = {};
let busMarkers = {};
let routeLines = {};
let activeOptimizationOverlay = null;

// Global transit modifiers (controlled by Admin panel)
let transitState = {
  trafficDelay: 0,      // Extra minutes per segment
  weatherCondition: 'clear', // 'clear', 'rain', 'snow'
  activeAlerts: [
    { id: 1, type: 'info', text: 'Welcome to Metroville Live Transit Tracker. Service running normally.' }
  ],
  selectedBusId: null,
  selectedStopId: null,
  systemLoadHistory: [38, 45, 52, 49, 58, 67, 72, 60, 52, 48, 44] // Historical points, 12th will be active value
};

function initTransitNetwork() {
  // Define stops with coordinates (Centered around a mock city grid in New York region)
  stops = {
    'central': { id: 'central', name: 'Central Grand Terminal', lat: 40.7300, lng: -73.9900, type: 'major' },
    'innovation': { id: 'innovation', name: 'Innovation Hub (Tech Park)', lat: 40.7580, lng: -73.9820, type: 'major' },
    'gateway': { id: 'gateway', name: 'Gateway Junction', lat: 40.7620, lng: -73.9600, type: 'transfer' },
    'airport': { id: 'airport', name: 'Airport Express Terminal', lat: 40.7420, lng: -73.9350, type: 'major' },
    'plaza': { id: 'plaza', name: 'Grand Plaza Mall', lat: 40.7080, lng: -73.9720, type: 'standard' },
    'university': { id: 'university', name: 'University Campus', lat: 40.6980, lng: -74.0100, type: 'major' },
    'marina': { id: 'marina', name: 'Coastal Marina & Waterfront', lat: 40.7250, lng: -74.0250, type: 'standard' },
    'heights': { id: 'heights', name: 'Sunset Heights Suburbs', lat: 40.7550, lng: -74.0180, type: 'standard' }
  };

  // Define transit routes with stop sequences
  routes = {
    'red': {
      id: 'red',
      name: 'Route 101 - Coast-to-Air Express',
      shortName: 'R101',
      color: '#F43F5E', // Rose/Red
      tailwindColor: 'rose-500',
      stops: ['marina', 'university', 'central', 'airport'],
      isCircular: false
    },
    'blue': {
      id: 'blue',
      name: 'Route 202 - Northern Hub Connector',
      shortName: 'B202',
      color: '#3B82F6', // Blue
      tailwindColor: 'blue-500',
      stops: ['heights', 'marina', 'central', 'gateway', 'innovation'],
      isCircular: false
    },
    'green': {
      id: 'green',
      name: 'Route 303 - Tech & Campus Link',
      shortName: 'G303',
      color: '#10B981', // Emerald/Green
      tailwindColor: 'emerald-500',
      stops: ['university', 'plaza', 'central', 'innovation'],
      isCircular: false
    },
    'gold': {
      id: 'gold',
      name: 'Route 404 - Circular Beltway',
      shortName: 'Y404',
      color: '#F59E0B', // Amber/Gold
      tailwindColor: 'amber-500',
      stops: ['central', 'gateway', 'airport', 'plaza', 'university', 'marina', 'central'],
      isCircular: true
    }
  };

  // Define simulated buses
  buses = [
    { id: 'B-101', routeId: 'red', positionIndex: 0, progress: 0.1, speed: 32, capacity: 55, occupancy: 12, direction: 1, status: 'active', driver: 'Marcus Vance' },
    { id: 'B-102', routeId: 'red', positionIndex: 2, progress: 0.5, speed: 28, capacity: 55, occupancy: 42, direction: -1, status: 'active', driver: 'Sarah Connor' },
    { id: 'B-201', routeId: 'blue', positionIndex: 1, progress: 0.7, speed: 35, capacity: 48, occupancy: 22, direction: 1, status: 'active', driver: 'Elena Rostova' },
    { id: 'B-202', routeId: 'blue', positionIndex: 3, progress: 0.2, speed: 30, capacity: 48, occupancy: 8, direction: -1, status: 'active', driver: 'David Kim' },
    { id: 'B-301', routeId: 'green', positionIndex: 0, progress: 0.9, speed: 25, capacity: 60, occupancy: 51, direction: 1, status: 'active', driver: 'Lando Calrissian' },
    { id: 'B-401', routeId: 'gold', positionIndex: 1, progress: 0.4, speed: 40, capacity: 70, occupancy: 35, direction: 1, status: 'active', driver: 'Winston Churchill' },
    { id: 'B-402', routeId: 'gold', positionIndex: 4, progress: 0.8, speed: 38, capacity: 70, occupancy: 62, direction: 1, status: 'active', driver: 'Amelia Earhart' }
  ];

  // Build Graph for Dijkstra
  buildNetworkGraph();
}

// Graph Builder for Pathfinding
function buildNetworkGraph() {
  networkGraph = {};
  
  // Initialize empty nodes
  Object.keys(stops).forEach(stopId => {
    networkGraph[stopId] = {};
  });

  // Calculate straight line distance (rough weight)
  function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c; // Distance in km
  }

  // Traverse routes to build edges
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeStops = route.stops;

    for (let i = 0; i < routeStops.length - 1; i++) {
      const u = routeStops[i];
      const v = routeStops[i+1];
      
      const s1 = stops[u];
      const s2 = stops[v];
      const dist = getDistance(s1.lat, s1.lng, s2.lat, s2.lng);
      
      // Base travel time in minutes: ~1.5 min per km + 1 min overhead
      const baseTime = (dist * 1.5) + 1.2;

      // Add edge u -> v
      if (!networkGraph[u][v]) networkGraph[u][v] = [];
      networkGraph[u][v].push({
        routeId: routeId,
        baseTime: baseTime,
        distance: dist
      });

      // If linear route, add edge v -> u
      if (!route.isCircular) {
        if (!networkGraph[v][u]) networkGraph[v][u] = [];
        networkGraph[v][u].push({
          routeId: routeId,
          baseTime: baseTime,
          distance: dist
        });
      }
    }
  });
}

// Get cost of edge taking current traffic/weather/status into account
function getEdgeWeight(u, v, routeId) {
  // Find the edge config
  const edges = networkGraph[u][v] || [];
  const edge = edges.find(e => e.routeId === routeId);
  if (!edge) return Infinity;

  // Check if route or bus breakdown affects this
  const activeBusesOnRoute = buses.filter(b => b.routeId === routeId && b.status === 'active');
  if (activeBusesOnRoute.length === 0) {
    return Infinity; // Line down!
  }

  // Calculate modifier
  let multiplier = 1.0;
  if (transitState.weatherCondition === 'rain') multiplier = 1.25;
  if (transitState.weatherCondition === 'snow') multiplier = 1.6;

  // Add traffic delay
  const trafficPenalty = transitState.trafficDelay;

  return (edge.baseTime * multiplier) + trafficPenalty;
}

/* ==========================================
   2. SINGLE PAGE APPLICATION ROUTING
   ========================================== */
function setupNavigation() {
  const navLinks = document.querySelectorAll('.nav-link');
  const pages = document.querySelectorAll('.page-view');

  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Update Nav active states
      navLinks.forEach(l => l.classList.remove('nav-link-active'));
      link.classList.add('nav-link-active');

      // Update Pages visibility
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      // Special action if transitioning to Map
      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });

  // Mobile Bottom bar support
  const mobileNavLinks = document.querySelectorAll('.mobile-nav-link');
  mobileNavLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Sync active state in mobile links
      mobileNavLinks.forEach(l => {
        l.classList.remove('text-indigo-400');
        l.classList.add('text-slate-400');
      });
      link.classList.remove('text-slate-400');
      link.classList.add('text-indigo-400');

      // Sync with sidebar selection
      const matchingSidebarLink = document.querySelector(`.nav-link[data-target="${targetPageId}"]`);
      if (matchingSidebarLink) {
        navLinks.forEach(l => l.classList.remove('nav-link-active'));
        matchingSidebarLink.classList.add('nav-link-active');
      }

      // Toggle views
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });
}

/* ==========================================
   3. LEAFLET MAP HANDLER
   ========================================== */
function initMap() {
  // Center around mock city coords
  map = L.map('leaflet-map-container', {
    zoomControl: false,
    maxBounds: [
      [40.6700, -74.0600], // South-West limit
      [40.7900, -73.9000]  // North-East limit
    ]
  }).setView([40.7300, -73.9850], 13);

  // Custom Zoom Control at bottom right
  L.control.zoom({
    position: 'bottomright'
  }).addTo(map);

  // CartoDB Dark Matter tile layer for an extremely premium futuristic dashboard style
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(map);

  // Add stop markers
  Object.keys(stops).forEach(stopId => {
    const stop = stops[stopId];
    
    // Custom DivIcon for standard/major stops
    const size = stop.type === 'major' ? 14 : 10;
    const border = stop.type === 'major' ? 'border-2 border-indigo-400' : 'border border-slate-400';
    const color = stop.type === 'major' ? 'bg-indigo-950' : 'bg-slate-900';
    
    const stopIcon = L.divIcon({
      html: `<div class="stop-marker-icon w-full h-full rounded-full ${border} ${color}"></div>`,
      className: 'stop-leaflet-icon',
      iconSize: [size, size],
      iconAnchor: [size/2, size/2]
    });

    const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon })
      .addTo(map)
      .bindPopup(createStopPopupHTML(stop));

    marker.on('click', () => {
      selectStop(stop.id);
    });

    stopMarkers[stopId] = marker;
  });

  // Draw routes as custom colored polyline overlays
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeCoordinates = route.stops.map(stopId => [stops[stopId].lat, stops[stopId].lng]);

    // Create polyline with shadow logic
    const routeLine = L.polyline(routeCoordinates, {
      color: route.color,
      weight: 4,
      opacity: 0.75,
      className: 'route-line-overlay'
    }).addTo(map);

    routeLines[routeId] = routeLine;
  });

  // Render initial buses
  updateBusMarkers();
}

function updateBusMarkers() {
  buses.forEach(bus => {
    const route = routes[bus.routeId];
    const coords = getBusCoordinates(bus);

    if (bus.status === 'broken') {
      // Remove broken bus from map if exists
      if (busMarkers[bus.id]) {
        map.removeLayer(busMarkers[bus.id]);
        delete busMarkers[bus.id];
      }
      return;
    }

    const busIconHTML = `
      <div class="bus-marker-icon w-full h-full rounded-full flex items-center justify-center border-2 border-white shadow-lg text-white text-[9px] font-bold"
           style="background-color: ${route.color}; box-shadow: 0 0 10px ${route.color};">
        ${route.shortName}
      </div>
    `;

    const busIcon = L.divIcon({
      html: busIconHTML,
      className: 'bus-leaflet-icon',
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });

    if (busMarkers[bus.id]) {
      // Smoothly update position
      busMarkers[bus.id].setLatLng(coords);
      // Update popup content dynamically if open
      if (busMarkers[bus.id].isPopupOpen()) {
        busMarkers[bus.id].setPopupContent(createBusPopupHTML(bus));
      }
    } else {
      // Create new marker
      const marker = L.marker(coords, { icon: busIcon })
        .addTo(map)
        .bindPopup(createBusPopupHTML(bus));
      
      marker.on('click', () => {
        selectBus(bus.id);
      });

      busMarkers[bus.id] = marker;
    }
  });
}

function selectBus(busId) {
  transitState.selectedBusId = busId;
  const bus = buses.find(b => b.id === busId);
  if (!bus) return;

  const route = routes[bus.routeId];
  
  // Show side inspector panel (or modal on mobile)
  const inspector = document.getElementById('map-inspector');
  inspector.classList.remove('hidden');

  // Fill bus info
  document.getElementById('inspect-title').innerText = `Bus ${bus.id} - ${route.shortName}`;
  document.getElementById('inspect-route-name').innerText = route.name;
  document.getElementById('inspect-driver').innerText = bus.driver;
  document.getElementById('inspect-speed').innerText = `${bus.speed} km/h`;
  document.getElementById('inspect-occupancy').innerText = `${bus.occupancy} / ${bus.capacity} (${Math.round((bus.occupancy/bus.capacity)*100)}%)`;
  
  // Status Pill
  const statusEl = document.getElementById('inspect-status');
  statusEl.className = 'px-2 py-0.5 rounded text-xs font-semibold';
  if (bus.occupancy / bus.capacity > 0.8) {
    statusEl.innerText = 'High Occupancy';
    statusEl.classList.add('bg-red-500/20', 'text-red-300');
  } else if (bus.occupancy / bus.capacity > 0.5) {
    statusEl.innerText = 'Moderately Full';
    statusEl.classList.add('bg-yellow-500/20', 'text-yellow-300');
  } else {
    statusEl.innerText = 'Seats Available';
    statusEl.classList.add('bg-emerald-500/20', 'text-emerald-300');
  }

  // Populate Next stops checklist
  const stopListEl = document.getElementById('inspect-stops-list');
  stopListEl.innerHTML = '';
  
  let stopsToRender = [];
  if (route.isCircular) {
    stopsToRender = [...route.stops];
  } else {
    stopsToRender = bus.direction === 1 ? [...route.stops] : [...route.stops].reverse();
  }

  stopsToRender.forEach((stopId, index) => {
    const stopObj = stops[stopId];
    const isCompleted = bus.direction === 1 
      ? index < bus.positionIndex 
      : index < (route.stops.length - 1 - bus.positionIndex);
    
    const isCurrent = bus.direction === 1
      ? index === bus.positionIndex
      : index === (route.stops.length - 1 - bus.positionIndex);

    const li = document.createElement('li');
    li.className = 'flex items-center gap-3 text-sm py-1.5';
    
    let iconClass = 'far fa-circle text-slate-500';
    let textClass = 'text-slate-400';
    if (isCompleted) {
      iconClass = 'fas fa-check-circle text-indigo-500';
      textClass = 'line-through text-slate-500';
    } else if (isCurrent) {
      iconClass = 'fas fa-dot-circle text-emerald-400 animate-pulse';
      textClass = 'text-white font-semibold';
    }

    li.innerHTML = `
      <i class="${iconClass}"></i>
      <span class="${textClass}">${stopObj.name}</span>
      ${isCurrent ? '<span class="text-[9px] bg-emerald-500/20 text-emerald-300 px-1 py-0.5 rounded ml-auto">ARRIVING</span>' : ''}
    `;
    stopListEl.appendChild(li);
  });
}

function selectStop(stopId) {
  transitState.selectedStopId = stopId;
  const stop = stops[stopId];
  if (!stop) return;

  // Add highlight animation or filter side menu.
  // Update popup
  if (stopMarkers[stopId]) {
    stopMarkers[stopId].openPopup();
  }
}

// Compute linear interpolation for moving buses
function getBusCoordinates(bus) {
  const route = routes[bus.routeId];
  const stopIndexA = bus.positionIndex;
  
  let stopIndexB = stopIndexA + bus.direction;
  if (route.isCircular) {
    stopIndexB = (stopIndexA + 1) % route.stops.length;
  }

  const stopA = stops[route.stops[stopIndexA]];
  const stopB = stops[route.stops[stopIndexB]];

  if (!stopA || !stopB) return [40.7300, -73.9900]; // Fallback

  const lat = stopA.lat + (stopB.lat - stopA.lat) * bus.progress;
  const lng = stopA.lng + (stopB.lng - stopA.lng) * bus.progress;

  return [lat, lng];
}

// HTML Builders for Leaflet Popups
function createBusPopupHTML(bus) {
  const route = routes[bus.routeId];
  const nextStopId = route.isCircular 
    ? route.stops[(bus.positionIndex + 1) % route.stops.length]
    : route.stops[bus.positionIndex + bus.direction];
  const nextStop = stops[nextStopId] ? stops[nextStopId].name : 'Terminus';

  return `
    <div class="p-1 font-sans">
      <div class="flex items-center gap-2 mb-1.5">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <span class="font-bold text-white text-sm">${bus.id}</span>
      </div>
      <div class="text-[11px] text-slate-300 space-y-1">
        <div><strong class="text-slate-400">Driver:</strong> ${bus.driver}</div>
        <div><strong class="text-slate-400">Next Stop:</strong> ${nextStop}</div>
        <div><strong class="text-slate-400">Load:</strong> ${bus.occupancy}/${bus.capacity} pax</div>
        <div><strong class="text-slate-400">Speed:</strong> ${bus.speed} km/h</div>
      </div>
    </div>
  `;
}

function createStopPopupHTML(stop) {
  const linesServing = Object.keys(routes).filter(rId => routes[rId].stops.includes(stop.id));
  
  let linesHTML = linesServing.map(rId => {
    const r = routes[rId];
    return `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold text-white" style="background-color: ${r.color}">${r.shortName}</span>`;
  }).join(' ');

  // Fetch upcoming buses on this stop
  let upcomingHTML = '';
  const upcomingBuses = buses.filter(b => b.status === 'active' && routes[b.routeId].stops.includes(stop.id));
  
  if (upcomingBuses.length > 0) {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-400 border-t border-white/10 pt-1.5">
      <strong>Next Arrivals:</strong>
      <ul class="mt-1 space-y-1">`;
    
    upcomingBuses.slice(0, 3).forEach(b => {
      const r = routes[b.routeId];
      // Estimate minutes based on index distance
      const stopIdx = r.stops.indexOf(stop.id);
      let distIndex = stopIdx - b.positionIndex;
      if (distIndex < 0 && r.isCircular) {
        distIndex += r.stops.length;
      }
      
      let eta = 0;
      if (distIndex > 0) {
        eta = Math.round(distIndex * 4.5 + (1 - b.progress) * 4);
      } else if (distIndex === 0) {
        eta = Math.round((1 - b.progress) * 4);
      } else {
        eta = Math.round((r.stops.length - b.positionIndex + stopIdx) * 4.5);
      }
      
      if (eta < 1) eta = 'Arriving';
      else eta = `${eta} min`;

      upcomingHTML += `<li class="flex justify-between">
        <span class="text-slate-300 font-semibold">${r.shortName} (${b.id})</span>
        <span class="text-emerald-400">${eta}</span>
      </li>`;
    });
    upcomingHTML += `</ul></div>`;
  } else {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-500 italic border-t border-white/10 pt-1">No upcoming buses scheduled.</div>`;
  }

  return `
    <div class="p-1 font-sans">
      <div class="font-bold text-white text-sm mb-1">${stop.name}</div>
      <div class="text-[10px] text-indigo-300 font-semibold uppercase tracking-wider mb-1.5">${stop.type} Station</div>
      <div class="flex gap-1.5">${linesHTML}</div>
      ${upcomingHTML}
    </div>
  `;
}

/* ==========================================
   4. SIMULATION TELEMETRY ENGINE
   ========================================== */
function startSimulation() {
  // Run loop every 2.5 seconds to advance buses
  setInterval(() => {
    buses.forEach(bus => {
      if (bus.status !== 'active') return;

      const route = routes[bus.routeId];
      
      // Speed fluctuations
      let speedVariance = (Math.random() - 0.5) * 5;
      bus.speed = Math.max(15, Math.min(65, Math.round(bus.speed + speedVariance)));
      
      // Occupancy changes slightly
      if (Math.random() > 0.7) {
        let change = Math.floor(Math.random() * 5) - 2;
        bus.occupancy = Math.max(2, Math.min(bus.capacity, bus.occupancy + change));
      }

      // Base step size
      let step = 0.05;
      // Delay factors
      if (transitState.weatherCondition === 'rain') step *= 0.8;
      if (transitState.weatherCondition === 'snow') step *= 0.6;
      if (transitState.trafficDelay > 0) step *= (1 / (1 + (transitState.trafficDelay / 10)));

      bus.progress += step;

      // Check segment transition
      if (bus.progress >= 1.0) {
        bus.progress = 0;
        
        // Go to next stop
        if (route.isCircular) {
          bus.positionIndex = (bus.positionIndex + 1) % route.stops.length;
        } else {
          bus.positionIndex += bus.direction;
          
          // Rebound if terminal reached
          if (bus.positionIndex >= route.stops.length - 1) {
            bus.positionIndex = route.stops.length - 1;
            bus.direction = -1;
          } else if (bus.positionIndex <= 0) {
            bus.positionIndex = 0;
            bus.direction = 1;
          }
        }
      }
    });

    // Update map overlays
    updateBusMarkers();
    
    // Live update inspectors and listings
    if (transitState.selectedBusId) {
      selectBus(transitState.selectedBusId);
    }
    
    updateSchedulesTable();
    updateDashboardMetrics();
  }, 2500);
}

/* ==========================================
   5. ROUTE OPTIMIZATION ENGINE (DIJKSTRA)
   ========================================== */
function optimizeRoute(startStopId, endStopId, criteria = 'fastest') {
  if (startStopId === endStopId) {
    return { status: 'error', message: 'Starting point and Destination cannot be the same.' };
  }

  const dist = {};
  const prev = {};
  const viaRoute = {}; // Track which route was used to reach node
  const queue = new Set();

  // Initialize
  Object.keys(stops).forEach(stopId => {
    dist[stopId] = Infinity;
    prev[stopId] = null;
    viaRoute[stopId] = null;
    queue.add(stopId);
  });

  dist[startStopId] = 0;

  while (queue.size > 0) {
    // Find node with minimum distance in queue
    let u = null;
    let minDist = Infinity;
    queue.forEach(node => {
      if (dist[node] < minDist) {
        minDist = dist[node];
        u = node;
      }
    });

    if (u === null || dist[u] === Infinity) break;
    if (u === endStopId) break; // Reached goal

    queue.delete(u);

    // Scan neighbors
    const neighbors = networkGraph[u] || {};
    Object.keys(neighbors).forEach(v => {
      if (!queue.has(v)) return; // Already processed

      const edges = neighbors[v];
      edges.forEach(edge => {
        // Calculate dynamic edge weight (travel time in minutes)
        let weight = getEdgeWeight(u, v, edge.routeId);
        
        // Apply transfer penalty
        let transferPenalty = 0;
        if (prev[u] && viaRoute[u] !== edge.routeId) {
          // If switching to another route, add a transfer penalty wait time (e.g. 5 minutes)
          transferPenalty = 5.0;
        }

        // Adjust for special criteria
        if (criteria === 'shortest') {
          // Minimize physical distance
          weight = edge.distance;
        } else if (criteria === 'transfers') {
          // Strongly weight transfers
          weight = 1 + (transferPenalty * 10);
        } else {
          // Fastest (default): time + transfer wait
          weight += transferPenalty;
        }

        const alt = dist[u] + weight;
        if (alt < dist[v]) {
          dist[v] = alt;
          prev[v] = u;
          viaRoute[v] = edge.routeId;
        }
      });
    });
  }

  // Reconstruct path
  if (dist[endStopId] === Infinity) {
    return { status: 'error', message: 'No route found between selected stops.' };
  }

  const path = [];
  let curr = endStopId;
  while (curr !== null) {
    path.unshift(curr);
    curr = prev[curr];
  }

  // Format steps/instructions
  const instructions = [];
  let totalDuration = 0;
  let totalDistance = 0;
  let transfers = 0;
  let currentSegment = null;

  for (let i = 0; i < path.length - 1; i++) {
    const u = path[i];
    const v = path[i+1];
    const routeId = viaRoute[v];
    const route = routes[routeId];

    const edges = networkGraph[u][v] || [];
    const edge = edges.find(e => e.routeId === routeId);
    
    // Add real-time dynamic weights
    const segmentTime = getEdgeWeight(u, v, routeId);

    totalDuration += segmentTime;
    totalDistance += edge.distance;

    // Detect transfer
    if (currentSegment && currentSegment.routeId !== routeId) {
      transfers++;
      instructions.push({
        type: 'transfer',
        fromRoute: currentSegment.routeId,
        toRoute: routeId,
        stopId: u,
        stopName: stops[u].name,
        time: 5.0 // Wait time
      });
      totalDuration += 5.0; // Add transfer overhead
    }

    if (!currentSegment || currentSegment.routeId !== routeId) {
      if (currentSegment) {
        // Close previous segment
        instructions.push(currentSegment);
      }
      currentSegment = {
        type: 'ride',
        routeId: routeId,
        routeName: route.name,
        routeColor: route.color,
        shortName: route.shortName,
        startStop: u,
        startStopName: stops[u].name,
        endStop: v,
        endStopName: stops[v].name,
        stopsCount: 1,
        duration: segmentTime,
        stopsTraversed: [stops[u].name, stops[v].name]
      };
    } else {
      currentSegment.endStop = v;
      currentSegment.endStopName = stops[v].name;
      currentSegment.stopsCount++;
      currentSegment.duration += segmentTime;
      currentSegment.stopsTraversed.push(stops[v].name);
    }
  }

  if (currentSegment) {
    instructions.push(currentSegment);
  }

  return {
    status: 'success',
    path: path,
    totalDuration: Math.round(totalDuration),
    totalDistance: parseFloat(totalDistance.toFixed(2)),
    transfers: transfers,
    instructions: instructions
  };
}

function handleRouteSearch() {
  const origin = document.getElementById('opt-origin').value;
  const destination = document.getElementById('opt-destination').value;
  const criteria = document.querySelector('input[name="opt-criteria"]:checked').value;

  const result = optimizeRoute(origin, destination, criteria);
  const resultsContainer = document.getElementById('optimization-results');
  
  // Clear previous overlays
  if (activeOptimizationOverlay) {
    map.removeLayer(activeOptimizationOverlay);
    activeOptimizationOverlay = null;
  }

  if (result.status === 'error') {
    resultsContainer.innerHTML = `
      <div class="p-4 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex gap-3">
        <i class="fas fa-exclamation-triangle mt-1"></i>
        <span>${result.message}</span>
      </div>
    `;
    return;
  }

  // Draw optimized path on map
  const pathCoords = result.path.map(stopId => [stops[stopId].lat, stops[stopId].lng]);
  activeOptimizationOverlay = L.polyline(pathCoords, {
    color: '#FFFFFF',
    weight: 6,
    opacity: 0.9,
    dashArray: '10, 10',
    className: 'optimized-path-overlay'
  }).addTo(map);

  // Zoom map to fit path bounds
  map.fitBounds(activeOptimizationOverlay.getBounds(), { padding: [50, 50] });

  // Render text instructions
  let html = `
    <div class="p-4 rounded-lg bg-indigo-950/30 border border-indigo-500/20 mb-4">
      <div class="flex items-center justify-between mb-3 border-b border-white/5 pb-2">
        <span class="text-slate-400 text-xs uppercase tracking-wider font-semibold">Optimized Path</span>
        <span class="text-[10px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded font-bold uppercase">${criteria}</span>
      </div>
      <div class="grid grid-cols-3 gap-3 text-center">
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDuration} <span class="text-xs text-slate-400">min</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Travel Time</div>
        </div>
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDistance} <span class="text-xs text-slate-400">km</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Distance</div>
        </div>
        <div>
          <div class="text-xl font-bold text-white">${result.transfers}</div>
          <div class="text-[10px] text-slate-500 uppercase">Transfers</div>
        </div>
      </div>
    </div>
    
    <div class="space-y-4">
  `;

  result.instructions.forEach((step, idx) => {
    if (step.type === 'ride') {
      const r = routes[step.routeId];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: ${step.routeColor}; border-color: ${step.routeColor}"></div>
          <div class="flex items-center gap-2 mb-1">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${step.routeColor}">
              ${step.shortName}
            </span>
            <span class="text-xs font-semibold text-slate-200">Board at ${step.startStopName}</span>
          </div>
          <div class="text-sm text-white font-medium">${step.routeName}</div>
          <div class="text-[11px] text-slate-400 mt-1 flex items-center gap-3">
            <span><i class="far fa-clock mr-1"></i>~${Math.round(step.duration)} min</span>
            <span><i class="fas fa-list-ul mr-1"></i>${step.stopsCount} stops</span>
          </div>
          
          <div class="mt-2 bg-slate-900/40 border border-white/5 rounded p-2 text-[11px] text-slate-400 hidden" id="substops-${idx}">
            <strong class="text-slate-300 block mb-1">Stop List:</strong>
            ${step.stopsTraversed.join(' &rarr; ')}
          </div>
          <button onclick="document.getElementById('substops-${idx}').classList.toggle('hidden')" class="text-[10px] text-indigo-400 hover:text-indigo-300 mt-1 focus:outline-none">
            Toggle intermediate stops
          </button>
        </div>
      `;
    } else if (step.type === 'transfer') {
      const fromR = routes[step.fromRoute];
      const toR = routes[step.toRoute];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: #A78BFA"></div>
          <div class="flex items-center gap-2 text-xs font-semibold text-indigo-300 mb-1">
            <i class="fas fa-exchange-alt"></i>
            <span>Transfer Point: ${step.stopName}</span>
          </div>
          <div class="text-[11px] text-slate-400">
            De-board <span class="text-white font-medium">${fromR.shortName}</span> and transfer to 
            <span class="text-white font-medium">${toR.shortName}</span>
          </div>
          <div class="text-[10px] text-emerald-400 mt-1">
            <i class="far fa-clock mr-1"></i>Estimated transfer wait: ~${step.time} min
          </div>
        </div>
      `;
    }
  });

  // End destination
  const lastStop = stops[result.path[result.path.length - 1]];
  html += `
      <div class="timeline-item">
        <div class="timeline-dot" style="background-color: #10B981"></div>
        <div class="text-xs font-bold text-emerald-400">Arrive at Destination</div>
        <div class="text-sm font-semibold text-white">${lastStop.name}</div>
      </div>
    </div>
  `;

  resultsContainer.innerHTML = html;
}

/* ==========================================
   6. SCHEDULES & SCHEDULE TABLE GENERATION
   ========================================== */
function updateSchedulesTable() {
  const tbody = document.getElementById('schedules-tbody');
  if (!tbody) return;

  tbody.innerHTML = '';
  const searchVal = document.getElementById('sched-search').value.toLowerCase();

  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    if (searchVal && !route.name.toLowerCase().includes(searchVal) && !route.shortName.toLowerCase().includes(searchVal)) {
      return;
    }

    const routeBuses = buses.filter(b => b.routeId === routeId);
    const activeCount = routeBuses.filter(b => b.status === 'active').length;
    const isOffline = activeCount === 0;

    let statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Operational</span>`;
    if (isOffline) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">Out of Service</span>`;
    } else if (transitState.trafficDelay > 5) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Minor Delays</span>`;
    }

    // Determine upcoming countdown for main station (Central)
    let countdownStr = 'N/A';
    if (!isOffline) {
      const centralIdx = route.stops.indexOf('central');
      if (centralIdx !== -1) {
        // Find nearest bus heading to central
        let minEta = Infinity;
        routeBuses.forEach(b => {
          if (b.status !== 'active') return;

          let diff = centralIdx - b.positionIndex;
          if (diff < 0 && route.isCircular) diff += route.stops.length;
          
          let eta = 0;
          if (diff > 0) {
            eta = Math.round(diff * 4.5 + (1 - b.progress) * 4);
          } else if (diff === 0) {
            eta = Math.round((1 - b.progress) * 4);
          } else {
            eta = Math.round((route.stops.length - b.positionIndex + centralIdx) * 4.5);
          }
          if (eta < minEta) minEta = eta;
        });
        
        countdownStr = minEta <= 1 ? 'Arriving' : `${minEta} min`;
      }
    }

    const row = document.createElement('tr');
    row.className = 'border-b border-white/5 hover:bg-white/[0.02] transition-colors';
    row.innerHTML = `
      <td class="px-4 py-3.5 flex items-center gap-3">
        <span class="px-2 py-1 rounded text-xs font-bold text-white shadow-md" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <div class="text-sm font-semibold text-white">${route.name}</div>
      </td>
      <td class="px-4 py-3.5 text-slate-300 text-sm">
        ${stops[route.stops[0]].name} &rarr; ${stops[route.stops[route.stops.length - 1]].name}
      </td>
      <td class="px-4 py-3.5 text-center text-sm font-semibold text-white">
        ${countdownStr === 'Arriving' ? '<span class="text-emerald-400 animate-pulse font-bold">Arriving</span>' : countdownStr}
      </td>
      <td class="px-4 py-3.5 text-center text-slate-300 text-sm">
        ${activeCount}
      </td>
      <td class="px-4 py-3.5 text-right">
        ${statusPill}
      </td>
    `;
    tbody.appendChild(row);
  });
}

/* ==========================================
   7. DASHBOARD METRICS CALCULATION
   ========================================== */
function updateDashboardMetrics() {
  const activeBuses = buses.filter(b => b.status === 'active');
  const brokenBuses = buses.filter(b => b.status === 'broken');

  // 1. Fleet count
  document.getElementById('dash-active-count').innerText = activeBuses.length;
  document.getElementById('dash-total-count').innerText = buses.length;

  // 2. Average ETA
  // Compute average of next arrival times for all stops served by active buses
  let etas = [];
  buses.forEach(b => {
    if (b.status !== 'active') return;
    let baseEta = Math.round((1 - b.progress) * 4);
    etas.push(baseEta + transitState.trafficDelay);
  });
  const avgEta = etas.length > 0 ? Math.round(etas.reduce((a, b) => a + b, 0) / etas.length) : 0;
  document.getElementById('dash-avg-eta').innerText = `${avgEta} min`;

  // 3. System Load (Average Occupancy)
  let totalOccupancy = activeBuses.reduce((sum, b) => sum + b.occupancy, 0);
  let totalCapacity = activeBuses.reduce((sum, b) => sum + b.capacity, 0);
  const sysLoad = totalCapacity > 0 ? Math.round((totalOccupancy / totalCapacity) * 100) : 0;
  document.getElementById('dash-sys-load').innerText = `${sysLoad}%`;

  // 4. Active Alerts
  document.getElementById('dash-alert-count').innerText = transitState.activeAlerts.length;

  // Populate Alert Marquee bar
  const alertMarqueeContent = document.getElementById('alert-marquee-text');
  if (alertMarqueeContent) {
    if (transitState.activeAlerts.length > 0) {
      alertMarqueeContent.innerHTML = transitState.activeAlerts.map(a => `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-exclamation-triangle text-amber-400"></i>
          <span>${a.text}</span>
        </span>
      `).join('');
    } else {
      alertMarqueeContent.innerHTML = `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-check-circle text-emerald-400"></i>
          <span>All lines running on time. Weather: ${transitState.weatherCondition.toUpperCase()}. No service alerts.</span>
        </span>
      `;
    }
  }

  // Build Recent Alerts list in dashboard
  const alertsList = document.getElementById('dash-alerts-list');
  if (alertsList) {
    alertsList.innerHTML = '';
    if (transitState.activeAlerts.length === 0) {
      alertsList.innerHTML = `
        <div class="text-sm text-slate-500 italic p-4 text-center">
          No service disruptions or warnings reported.
        </div>
      `;
    } else {
      transitState.activeAlerts.forEach(alert => {
        const item = document.createElement('div');
        item.className = 'p-3 rounded bg-slate-900/60 border-l-4 border-amber-500 flex gap-3 text-sm';
        item.innerHTML = `
          <i class="fas fa-exclamation-circle text-amber-500 mt-0.5"></i>
          <div>
            <div class="font-semibold text-white">${alert.text}</div>
            <div class="text-[10px] text-slate-500 mt-0.5">Reported: Just Now</div>
          </div>
        `;
        alertsList.appendChild(item);
      });
    }
  }

  // Populate Fleet Health in Dashboard
  const fleetGrid = document.getElementById('dash-fleet-grid');
  if (fleetGrid) {
    fleetGrid.innerHTML = '';
    buses.forEach(b => {
      const route = routes[b.routeId];
      const isBroken = b.status === 'broken';
      const capPct = Math.round((b.occupancy / b.capacity) * 100);
      
      let statusColor = 'bg-emerald-500 shadow-[0_0_8px_#10B981]';
      if (isBroken) statusColor = 'bg-rose-500 shadow-[0_0_8px_#EF4444]';
      else if (capPct > 80) statusColor = 'bg-yellow-500 shadow-[0_0_8px_#F59E0B]';

      const card = document.createElement('div');
      card.className = 'glass-panel p-3.5 rounded-lg flex flex-col gap-3 border border-white/5 transition-all duration-300 hover:border-white/10 hover:shadow-lg';
      card.innerHTML = `
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-2.5 h-2.5 rounded-full ${statusColor}"></div>
            <div>
              <div class="text-sm font-bold text-white flex items-center gap-2">
                <span>${b.id}</span>
                <span class="px-1.5 py-0.2 bg-white/10 text-white rounded text-[8px] font-semibold">${route.shortName}</span>
              </div>
              <div class="text-[10px] text-slate-400 uppercase font-medium mt-0.5">${b.driver}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs font-semibold text-white">${capPct}% Occupied</div>
            <div class="text-[10px] text-slate-400 mt-0.5">${b.speed} km/h</div>
          </div>
        </div>
        <div class="space-y-1">
          <div class="progress-bar-bg w-full">
            <div class="progress-bar-fill" style="width: ${capPct}%; background-color: ${isBroken ? '#EF4444' : route.color}; box-shadow: 0 0 6px ${isBroken ? '#EF4444' : route.color}80;"></div>
          </div>
        </div>
      `;
      fleetGrid.appendChild(card);
    });
  }

  // 5. Update Load Chart
  updateDashboardChart(sysLoad);
}

function updateDashboardChart(currentLoad) {
  const chartEl = document.getElementById('dashboard-load-chart');
  if (!chartEl) return;

  // Append new load, remove oldest
  transitState.systemLoadHistory.push(currentLoad);
  if (transitState.systemLoadHistory.length > 12) {
    transitState.systemLoadHistory.shift();
  }

  chartEl.innerHTML = '';
  
  transitState.systemLoadHistory.forEach((val, idx) => {
    // Generate label: e.g. "Now", or "-10m", "-20m", etc.
    const diffMin = (12 - 1 - idx) * 10;
    const label = diffMin === 0 ? 'Now' : `-${diffMin}m`;

    const barContainer = document.createElement('div');
    barContainer.className = 'chart-bar-container';
    
    // Choose color gradient based on value
    let fromColor = 'rgba(99, 102, 241, 0.15)';
    let toColor = '#6366F1'; // Accent indigo
    if (val > 80) {
      fromColor = 'rgba(239, 68, 68, 0.15)';
      toColor = '#EF4444'; // Red
    } else if (val > 55) {
      fromColor = 'rgba(245, 158, 11, 0.15)';
      toColor = '#F59E0B'; // Amber
    }

    barContainer.innerHTML = `
      <div class="chart-tooltip">
        <span class="font-bold text-white">${val}% Load</span>
        <span class="text-slate-400 block">${label}</span>
      </div>
      <div class="chart-bar" style="height: ${Math.max(10, val)}%; background: linear-gradient(to top, ${fromColor} 0%, ${toColor} 100%); box-shadow: 0 0 10px ${toColor}25;"></div>
    `;
    chartEl.appendChild(barContainer);
  });
}

/* ==========================================
   8. ADMIN INTERFACES & INPUT EVENT LISTENERS
   ========================================== */
function setupEventListeners() {
  // Optimization Search Trigger
  const optSubmit = document.getElementById('opt-find-route');
  if (optSubmit) {
    optSubmit.addEventListener('click', handleRouteSearch);
  }

  // Schedules Search Trigger
  const schedSearch = document.getElementById('sched-search');
  if (schedSearch) {
    schedSearch.addEventListener('input', updateSchedulesTable);
  }

  // Admin Controls
  // 1. Weather dropdown
  const weatherSelect = document.getElementById('admin-weather');
  if (weatherSelect) {
    weatherSelect.addEventListener('change', (e) => {
      transitState.weatherCondition = e.target.value;
      addNotification(`Weather changed to ${e.target.value.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 2. Traffic slider
  const trafficSlider = document.getElementById('admin-traffic');
  const trafficVal = document.getElementById('admin-traffic-value');
  if (trafficSlider && trafficVal) {
    trafficSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value);
      transitState.trafficDelay = val;
      trafficVal.innerText = `${val}m`;
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 3. Inject breakdown
  const busDropdown = document.getElementById('admin-bus-dropdown');
  const breakdownBtn = document.getElementById('admin-trigger-breakdown');
  if (busDropdown && breakdownBtn) {
    // Populate dropdown with active buses
    const updateDropdown = () => {
      busDropdown.innerHTML = '';
      buses.forEach(b => {
        const option = document.createElement('option');
        option.value = b.id;
        option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
        busDropdown.appendChild(option);
      });
    };
    
    updateDropdown();

    breakdownBtn.addEventListener('click', () => {
      const selectedBusId = busDropdown.value;
      const bus = buses.find(b => b.id === selectedBusId);
      if (!bus) return;

      if (bus.status === 'active') {
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        // Add to active alerts
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        bus.status = 'active';
        bus.speed = 30;
        bus.occupancy = Math.floor(Math.random() * 20) + 10;
        addNotification(`RESOLVED: Bus ${bus.id} resolved failure and rejoined network.`, 'success');
        // Remove from alerts
        transitState.activeAlerts = transitState.activeAlerts.filter(
          a => !a.text.includes(`${routes[bus.routeId].shortName} line due to vehicle breakdown`)
        );
      }
      
      updateDropdown();
      buildNetworkGraph(); // Recompile edges
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Inject alert
  const alertInput = document.getElementById('admin-alert-text');
  const alertBtn = document.getElementById('admin-submit-alert');
  const clearAlertsBtn = document.getElementById('admin-clear-alerts');
  if (alertInput && alertBtn && clearAlertsBtn) {
    alertBtn.addEventListener('click', () => {
      const text = alertInput.value.trim();
      if (!text) return;

      transitState.activeAlerts.push({
        id: Date.now(),
        type: 'warning',
        text: text
      });
      alertInput.value = '';
      addNotification(`New alert broadcated to system billboard.`);
      updateDashboardMetrics();
    });

    clearAlertsBtn.addEventListener('click', () => {
      transitState.activeAlerts = [];
      addNotification(`Cleared all active service announcements.`);
      updateDashboardMetrics();
    });
  }

  // Quick Dispatch Actions
  // 1. Weather toggle
  const btnQuickWeather = document.getElementById('quick-action-weather');
  if (btnQuickWeather) {
    btnQuickWeather.addEventListener('click', () => {
      const conditions = ['clear', 'rain', 'snow'];
      const nextIndex = (conditions.indexOf(transitState.weatherCondition) + 1) % conditions.length;
      const nextCondition = conditions[nextIndex];
      transitState.weatherCondition = nextCondition;

      // Sync with Admin Console dropdown
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = nextCondition;

      addNotification(`Weather changed to ${nextCondition.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 2. Traffic toggle
  const btnQuickTraffic = document.getElementById('quick-action-traffic');
  if (btnQuickTraffic) {
    btnQuickTraffic.addEventListener('click', () => {
      const delays = [0, 5, 10, 15];
      const nextIndex = (delays.indexOf(transitState.trafficDelay) + 1) % delays.length;
      const nextDelay = delays[nextIndex];
      transitState.trafficDelay = nextDelay;

      // Sync with Admin Console controls
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = nextDelay;
      if (trafficVal) trafficVal.innerText = `${nextDelay}m`;

      addNotification(`Traffic delay margin set to +${nextDelay} min between stops.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 3. Disruption toggle (mechanical breakdown)
  const btnQuickDisruption = document.getElementById('quick-action-disruption');
  if (btnQuickDisruption) {
    btnQuickDisruption.addEventListener('click', () => {
      const activeBuses = buses.filter(b => b.status === 'active');
      if (activeBuses.length > 0) {
        const bus = activeBuses[Math.floor(Math.random() * activeBuses.length)];
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        const brokenBus = buses.find(b => b.status === 'broken');
        if (brokenBus) {
          brokenBus.status = 'active';
          brokenBus.speed = 30;
          brokenBus.occupancy = Math.floor(Math.random() * 20) + 10;
          addNotification(`RESOLVED: Bus ${brokenBus.id} resolved failure and rejoined network.`, 'success');
          transitState.activeAlerts = transitState.activeAlerts.filter(
            a => !a.text.includes(`${routes[brokenBus.routeId].shortName} line due to vehicle breakdown`)
          );
        }
      }

      // Sync Admin dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Reset Network systems
  const btnQuickReset = document.getElementById('quick-action-reset');
  if (btnQuickReset) {
    btnQuickReset.addEventListener('click', () => {
      // Reset weather
      transitState.weatherCondition = 'clear';
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = 'clear';

      // Reset traffic
      transitState.trafficDelay = 0;
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = 0;
      if (trafficVal) trafficVal.innerText = '0m';

      // Repair all broken buses
      buses.forEach(bus => {
        if (bus.status === 'broken') {
          bus.status = 'active';
          bus.speed = 30;
          bus.occupancy = Math.floor(Math.random() * 20) + 10;
        }
      });

      // Clear alerts
      transitState.activeAlerts = [];

      // Sync dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }

      addNotification(`Network reset. Weather: CLEAR, Delays: NONE, Fleet status: OPERATIONAL.`, 'success');
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }
}

// Side notification drawer helper
function addNotification(message, type = 'info') {
  const container = document.getElementById('notification-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'glass-panel p-3.5 rounded-lg border flex gap-3 text-sm animate-fade-in shadow-lg w-72 mb-3 transform translate-x-12 opacity-0 transition-all duration-300';
  
  let icon = '<i class="fas fa-info-circle text-indigo-400"></i>';
  let border = 'border-indigo-500/30';
  if (type === 'danger') {
    icon = '<i class="fas fa-times-circle text-rose-500"></i>';
    border = 'border-rose-500/30';
  } else if (type === 'success') {
    icon = '<i class="fas fa-check-circle text-emerald-400"></i>';
    border = 'border-emerald-500/30';
  }

  toast.classList.add(border);
  toast.innerHTML = `
    <div class="mt-0.5">${icon}</div>
    <div class="flex-1">
      <div class="font-semibold text-white">System Advisory</div>
      <div class="text-slate-300 text-xs mt-0.5">${message}</div>
    </div>
  `;

  container.appendChild(toast);
  
  // Animate in
  setTimeout(() => {
    toast.classList.remove('translate-x-12', 'opacity-0');
  }, 50);

  // Remove after 4 seconds
  setTimeout(() => {
    toast.classList.add('translate-x-12', 'opacity-0');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4500);
}
// Metroville Transit Network - Core Logic & Telemetry Simulation
document.addEventListener('DOMContentLoaded', () => {
  // Initialize SPA navigation
  setupNavigation();

  // Initialize transit data
  initTransitNetwork();

  // Initialize Map
  initMap();

  // Start Simulation Loop
  startSimulation();

  // Setup UI Event Listeners
  setupEventListeners();

  // Initial dashboard update
  updateDashboardMetrics();
});

/* ==========================================
   1. TRANSIT NETWORK CONFIGURATION & STATE
   ========================================== */
let stops = {};
let routes = {};
let buses = [];
let networkGraph = {}; // Graph structure for Dijkstra: { stopId: { neighborStopId: { routeId: '...', baseWeight: 10 } } }
let map = null;
let stopMarkers = {};
let busMarkers = {};
let routeLines = {};
let activeOptimizationOverlay = null;

// Global transit modifiers (controlled by Admin panel)
let transitState = {
  trafficDelay: 0,      // Extra minutes per segment
  weatherCondition: 'clear', // 'clear', 'rain', 'snow'
  activeAlerts: [
    { id: 1, type: 'info', text: 'Welcome to Metroville Live Transit Tracker. Service running normally.' }
  ],
  selectedBusId: null,
  selectedStopId: null,
  systemLoadHistory: [38, 45, 52, 49, 58, 67, 72, 60, 52, 48, 44] // Historical points, 12th will be active value
};

function initTransitNetwork() {
  // Define stops with coordinates (Centered around a mock city grid in New York region)
  stops = {
    'central': { id: 'central', name: 'Central Grand Terminal', lat: 40.7300, lng: -73.9900, type: 'major' },
    'innovation': { id: 'innovation', name: 'Innovation Hub (Tech Park)', lat: 40.7580, lng: -73.9820, type: 'major' },
    'gateway': { id: 'gateway', name: 'Gateway Junction', lat: 40.7620, lng: -73.9600, type: 'transfer' },
    'airport': { id: 'airport', name: 'Airport Express Terminal', lat: 40.7420, lng: -73.9350, type: 'major' },
    'plaza': { id: 'plaza', name: 'Grand Plaza Mall', lat: 40.7080, lng: -73.9720, type: 'standard' },
    'university': { id: 'university', name: 'University Campus', lat: 40.6980, lng: -74.0100, type: 'major' },
    'marina': { id: 'marina', name: 'Coastal Marina & Waterfront', lat: 40.7250, lng: -74.0250, type: 'standard' },
    'heights': { id: 'heights', name: 'Sunset Heights Suburbs', lat: 40.7550, lng: -74.0180, type: 'standard' }
  };

  // Define transit routes with stop sequences
  routes = {
    'red': {
      id: 'red',
      name: 'Route 101 - Coast-to-Air Express',
      shortName: 'R101',
      color: '#F43F5E', // Rose/Red
      tailwindColor: 'rose-500',
      stops: ['marina', 'university', 'central', 'airport'],
      isCircular: false
    },
    'blue': {
      id: 'blue',
      name: 'Route 202 - Northern Hub Connector',
      shortName: 'B202',
      color: '#3B82F6', // Blue
      tailwindColor: 'blue-500',
      stops: ['heights', 'marina', 'central', 'gateway', 'innovation'],
      isCircular: false
    },
    'green': {
      id: 'green',
      name: 'Route 303 - Tech & Campus Link',
      shortName: 'G303',
      color: '#10B981', // Emerald/Green
      tailwindColor: 'emerald-500',
      stops: ['university', 'plaza', 'central', 'innovation'],
      isCircular: false
    },
    'gold': {
      id: 'gold',
      name: 'Route 404 - Circular Beltway',
      shortName: 'Y404',
      color: '#F59E0B', // Amber/Gold
      tailwindColor: 'amber-500',
      stops: ['central', 'gateway', 'airport', 'plaza', 'university', 'marina', 'central'],
      isCircular: true
    }
  };

  // Define simulated buses
  buses = [
    { id: 'B-101', routeId: 'red', positionIndex: 0, progress: 0.1, speed: 32, capacity: 55, occupancy: 12, direction: 1, status: 'active', driver: 'Marcus Vance' },
    { id: 'B-102', routeId: 'red', positionIndex: 2, progress: 0.5, speed: 28, capacity: 55, occupancy: 42, direction: -1, status: 'active', driver: 'Sarah Connor' },
    { id: 'B-201', routeId: 'blue', positionIndex: 1, progress: 0.7, speed: 35, capacity: 48, occupancy: 22, direction: 1, status: 'active', driver: 'Elena Rostova' },
    { id: 'B-202', routeId: 'blue', positionIndex: 3, progress: 0.2, speed: 30, capacity: 48, occupancy: 8, direction: -1, status: 'active', driver: 'David Kim' },
    { id: 'B-301', routeId: 'green', positionIndex: 0, progress: 0.9, speed: 25, capacity: 60, occupancy: 51, direction: 1, status: 'active', driver: 'Lando Calrissian' },
    { id: 'B-401', routeId: 'gold', positionIndex: 1, progress: 0.4, speed: 40, capacity: 70, occupancy: 35, direction: 1, status: 'active', driver: 'Winston Churchill' },
    { id: 'B-402', routeId: 'gold', positionIndex: 4, progress: 0.8, speed: 38, capacity: 70, occupancy: 62, direction: 1, status: 'active', driver: 'Amelia Earhart' }
  ];

  // Build Graph for Dijkstra
  buildNetworkGraph();
}

// Graph Builder for Pathfinding
function buildNetworkGraph() {
  networkGraph = {};
  
  // Initialize empty nodes
  Object.keys(stops).forEach(stopId => {
    networkGraph[stopId] = {};
  });

  // Calculate straight line distance (rough weight)
  function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c; // Distance in km
  }

  // Traverse routes to build edges
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeStops = route.stops;

    for (let i = 0; i < routeStops.length - 1; i++) {
      const u = routeStops[i];
      const v = routeStops[i+1];
      
      const s1 = stops[u];
      const s2 = stops[v];
      const dist = getDistance(s1.lat, s1.lng, s2.lat, s2.lng);
      
      // Base travel time in minutes: ~1.5 min per km + 1 min overhead
      const baseTime = (dist * 1.5) + 1.2;

      // Add edge u -> v
      if (!networkGraph[u][v]) networkGraph[u][v] = [];
      networkGraph[u][v].push({
        routeId: routeId,
        baseTime: baseTime,
        distance: dist
      });

      // If linear route, add edge v -> u
      if (!route.isCircular) {
        if (!networkGraph[v][u]) networkGraph[v][u] = [];
        networkGraph[v][u].push({
          routeId: routeId,
          baseTime: baseTime,
          distance: dist
        });
      }
    }
  });
}

// Get cost of edge taking current traffic/weather/status into account
function getEdgeWeight(u, v, routeId) {
  // Find the edge config
  const edges = networkGraph[u][v] || [];
  const edge = edges.find(e => e.routeId === routeId);
  if (!edge) return Infinity;

  // Check if route or bus breakdown affects this
  const activeBusesOnRoute = buses.filter(b => b.routeId === routeId && b.status === 'active');
  if (activeBusesOnRoute.length === 0) {
    return Infinity; // Line down!
  }

  // Calculate modifier
  let multiplier = 1.0;
  if (transitState.weatherCondition === 'rain') multiplier = 1.25;
  if (transitState.weatherCondition === 'snow') multiplier = 1.6;

  // Add traffic delay
  const trafficPenalty = transitState.trafficDelay;

  return (edge.baseTime * multiplier) + trafficPenalty;
}

/* ==========================================
   2. SINGLE PAGE APPLICATION ROUTING
   ========================================== */
function setupNavigation() {
  const navLinks = document.querySelectorAll('.nav-link');
  const pages = document.querySelectorAll('.page-view');

  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Update Nav active states
      navLinks.forEach(l => l.classList.remove('nav-link-active'));
      link.classList.add('nav-link-active');

      // Update Pages visibility
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      // Special action if transitioning to Map
      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });

  // Mobile Bottom bar support
  const mobileNavLinks = document.querySelectorAll('.mobile-nav-link');
  mobileNavLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Sync active state in mobile links
      mobileNavLinks.forEach(l => {
        l.classList.remove('text-indigo-400');
        l.classList.add('text-slate-400');
      });
      link.classList.remove('text-slate-400');
      link.classList.add('text-indigo-400');

      // Sync with sidebar selection
      const matchingSidebarLink = document.querySelector(`.nav-link[data-target="${targetPageId}"]`);
      if (matchingSidebarLink) {
        navLinks.forEach(l => l.classList.remove('nav-link-active'));
        matchingSidebarLink.classList.add('nav-link-active');
      }

      // Toggle views
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });
}

/* ==========================================
   3. LEAFLET MAP HANDLER
   ========================================== */
function initMap() {
  // Center around mock city coords
  map = L.map('leaflet-map-container', {
    zoomControl: false,
    maxBounds: [
      [40.6700, -74.0600], // South-West limit
      [40.7900, -73.9000]  // North-East limit
    ]
  }).setView([40.7300, -73.9850], 13);

  // Custom Zoom Control at bottom right
  L.control.zoom({
    position: 'bottomright'
  }).addTo(map);

  // CartoDB Dark Matter tile layer for an extremely premium futuristic dashboard style
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(map);

  // Add stop markers
  Object.keys(stops).forEach(stopId => {
    const stop = stops[stopId];
    
    // Custom DivIcon for standard/major stops
    const size = stop.type === 'major' ? 14 : 10;
    const border = stop.type === 'major' ? 'border-2 border-indigo-400' : 'border border-slate-400';
    const color = stop.type === 'major' ? 'bg-indigo-950' : 'bg-slate-900';
    
    const stopIcon = L.divIcon({
      html: `<div class="stop-marker-icon w-full h-full rounded-full ${border} ${color}"></div>`,
      className: 'stop-leaflet-icon',
      iconSize: [size, size],
      iconAnchor: [size/2, size/2]
    });

    const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon })
      .addTo(map)
      .bindPopup(createStopPopupHTML(stop));

    marker.on('click', () => {
      selectStop(stop.id);
    });

    stopMarkers[stopId] = marker;
  });

  // Draw routes as custom colored polyline overlays
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeCoordinates = route.stops.map(stopId => [stops[stopId].lat, stops[stopId].lng]);

    // Create polyline with shadow logic
    const routeLine = L.polyline(routeCoordinates, {
      color: route.color,
      weight: 4,
      opacity: 0.75,
      className: 'route-line-overlay'
    }).addTo(map);

    routeLines[routeId] = routeLine;
  });

  // Render initial buses
  updateBusMarkers();
}

function updateBusMarkers() {
  buses.forEach(bus => {
    const route = routes[bus.routeId];
    const coords = getBusCoordinates(bus);

    if (bus.status === 'broken') {
      // Remove broken bus from map if exists
      if (busMarkers[bus.id]) {
        map.removeLayer(busMarkers[bus.id]);
        delete busMarkers[bus.id];
      }
      return;
    }

    const busIconHTML = `
      <div class="bus-marker-icon w-full h-full rounded-full flex items-center justify-center border-2 border-white shadow-lg text-white text-[9px] font-bold"
           style="background-color: ${route.color}; box-shadow: 0 0 10px ${route.color};">
        ${route.shortName}
      </div>
    `;

    const busIcon = L.divIcon({
      html: busIconHTML,
      className: 'bus-leaflet-icon',
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });

    if (busMarkers[bus.id]) {
      // Smoothly update position
      busMarkers[bus.id].setLatLng(coords);
      // Update popup content dynamically if open
      if (busMarkers[bus.id].isPopupOpen()) {
        busMarkers[bus.id].setPopupContent(createBusPopupHTML(bus));
      }
    } else {
      // Create new marker
      const marker = L.marker(coords, { icon: busIcon })
        .addTo(map)
        .bindPopup(createBusPopupHTML(bus));
      
      marker.on('click', () => {
        selectBus(bus.id);
      });

      busMarkers[bus.id] = marker;
    }
  });
}

function selectBus(busId) {
  transitState.selectedBusId = busId;
  const bus = buses.find(b => b.id === busId);
  if (!bus) return;

  const route = routes[bus.routeId];
  
  // Show side inspector panel (or modal on mobile)
  const inspector = document.getElementById('map-inspector');
  inspector.classList.remove('hidden');

  // Fill bus info
  document.getElementById('inspect-title').innerText = `Bus ${bus.id} - ${route.shortName}`;
  document.getElementById('inspect-route-name').innerText = route.name;
  document.getElementById('inspect-driver').innerText = bus.driver;
  document.getElementById('inspect-speed').innerText = `${bus.speed} km/h`;
  document.getElementById('inspect-occupancy').innerText = `${bus.occupancy} / ${bus.capacity} (${Math.round((bus.occupancy/bus.capacity)*100)}%)`;
  
  // Status Pill
  const statusEl = document.getElementById('inspect-status');
  statusEl.className = 'px-2 py-0.5 rounded text-xs font-semibold';
  if (bus.occupancy / bus.capacity > 0.8) {
    statusEl.innerText = 'High Occupancy';
    statusEl.classList.add('bg-red-500/20', 'text-red-300');
  } else if (bus.occupancy / bus.capacity > 0.5) {
    statusEl.innerText = 'Moderately Full';
    statusEl.classList.add('bg-yellow-500/20', 'text-yellow-300');
  } else {
    statusEl.innerText = 'Seats Available';
    statusEl.classList.add('bg-emerald-500/20', 'text-emerald-300');
  }

  // Populate Next stops checklist
  const stopListEl = document.getElementById('inspect-stops-list');
  stopListEl.innerHTML = '';
  
  let stopsToRender = [];
  if (route.isCircular) {
    stopsToRender = [...route.stops];
  } else {
    stopsToRender = bus.direction === 1 ? [...route.stops] : [...route.stops].reverse();
  }

  stopsToRender.forEach((stopId, index) => {
    const stopObj = stops[stopId];
    const isCompleted = bus.direction === 1 
      ? index < bus.positionIndex 
      : index < (route.stops.length - 1 - bus.positionIndex);
    
    const isCurrent = bus.direction === 1
      ? index === bus.positionIndex
      : index === (route.stops.length - 1 - bus.positionIndex);

    const li = document.createElement('li');
    li.className = 'flex items-center gap-3 text-sm py-1.5';
    
    let iconClass = 'far fa-circle text-slate-500';
    let textClass = 'text-slate-400';
    if (isCompleted) {
      iconClass = 'fas fa-check-circle text-indigo-500';
      textClass = 'line-through text-slate-500';
    } else if (isCurrent) {
      iconClass = 'fas fa-dot-circle text-emerald-400 animate-pulse';
      textClass = 'text-white font-semibold';
    }

    li.innerHTML = `
      <i class="${iconClass}"></i>
      <span class="${textClass}">${stopObj.name}</span>
      ${isCurrent ? '<span class="text-[9px] bg-emerald-500/20 text-emerald-300 px-1 py-0.5 rounded ml-auto">ARRIVING</span>' : ''}
    `;
    stopListEl.appendChild(li);
  });
}

function selectStop(stopId) {
  transitState.selectedStopId = stopId;
  const stop = stops[stopId];
  if (!stop) return;

  // Add highlight animation or filter side menu.
  // Update popup
  if (stopMarkers[stopId]) {
    stopMarkers[stopId].openPopup();
  }
}

// Compute linear interpolation for moving buses
function getBusCoordinates(bus) {
  const route = routes[bus.routeId];
  const stopIndexA = bus.positionIndex;
  
  let stopIndexB = stopIndexA + bus.direction;
  if (route.isCircular) {
    stopIndexB = (stopIndexA + 1) % route.stops.length;
  }

  const stopA = stops[route.stops[stopIndexA]];
  const stopB = stops[route.stops[stopIndexB]];

  if (!stopA || !stopB) return [40.7300, -73.9900]; // Fallback

  const lat = stopA.lat + (stopB.lat - stopA.lat) * bus.progress;
  const lng = stopA.lng + (stopB.lng - stopA.lng) * bus.progress;

  return [lat, lng];
}

// HTML Builders for Leaflet Popups
function createBusPopupHTML(bus) {
  const route = routes[bus.routeId];
  const nextStopId = route.isCircular 
    ? route.stops[(bus.positionIndex + 1) % route.stops.length]
    : route.stops[bus.positionIndex + bus.direction];
  const nextStop = stops[nextStopId] ? stops[nextStopId].name : 'Terminus';

  return `
    <div class="p-1 font-sans">
      <div class="flex items-center gap-2 mb-1.5">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <span class="font-bold text-white text-sm">${bus.id}</span>
      </div>
      <div class="text-[11px] text-slate-300 space-y-1">
        <div><strong class="text-slate-400">Driver:</strong> ${bus.driver}</div>
        <div><strong class="text-slate-400">Next Stop:</strong> ${nextStop}</div>
        <div><strong class="text-slate-400">Load:</strong> ${bus.occupancy}/${bus.capacity} pax</div>
        <div><strong class="text-slate-400">Speed:</strong> ${bus.speed} km/h</div>
      </div>
    </div>
  `;
}

function createStopPopupHTML(stop) {
  const linesServing = Object.keys(routes).filter(rId => routes[rId].stops.includes(stop.id));
  
  let linesHTML = linesServing.map(rId => {
    const r = routes[rId];
    return `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold text-white" style="background-color: ${r.color}">${r.shortName}</span>`;
  }).join(' ');

  // Fetch upcoming buses on this stop
  let upcomingHTML = '';
  const upcomingBuses = buses.filter(b => b.status === 'active' && routes[b.routeId].stops.includes(stop.id));
  
  if (upcomingBuses.length > 0) {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-400 border-t border-white/10 pt-1.5">
      <strong>Next Arrivals:</strong>
      <ul class="mt-1 space-y-1">`;
    
    upcomingBuses.slice(0, 3).forEach(b => {
      const r = routes[b.routeId];
      // Estimate minutes based on index distance
      const stopIdx = r.stops.indexOf(stop.id);
      let distIndex = stopIdx - b.positionIndex;
      if (distIndex < 0 && r.isCircular) {
        distIndex += r.stops.length;
      }
      
      let eta = 0;
      if (distIndex > 0) {
        eta = Math.round(distIndex * 4.5 + (1 - b.progress) * 4);
      } else if (distIndex === 0) {
        eta = Math.round((1 - b.progress) * 4);
      } else {
        eta = Math.round((r.stops.length - b.positionIndex + stopIdx) * 4.5);
      }
      
      if (eta < 1) eta = 'Arriving';
      else eta = `${eta} min`;

      upcomingHTML += `<li class="flex justify-between">
        <span class="text-slate-300 font-semibold">${r.shortName} (${b.id})</span>
        <span class="text-emerald-400">${eta}</span>
      </li>`;
    });
    upcomingHTML += `</ul></div>`;
  } else {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-500 italic border-t border-white/10 pt-1">No upcoming buses scheduled.</div>`;
  }

  return `
    <div class="p-1 font-sans">
      <div class="font-bold text-white text-sm mb-1">${stop.name}</div>
      <div class="text-[10px] text-indigo-300 font-semibold uppercase tracking-wider mb-1.5">${stop.type} Station</div>
      <div class="flex gap-1.5">${linesHTML}</div>
      ${upcomingHTML}
    </div>
  `;
}

/* ==========================================
   4. SIMULATION TELEMETRY ENGINE
   ========================================== */
function startSimulation() {
  // Run loop every 2.5 seconds to advance buses
  setInterval(() => {
    buses.forEach(bus => {
      if (bus.status !== 'active') return;

      const route = routes[bus.routeId];
      
      // Speed fluctuations
      let speedVariance = (Math.random() - 0.5) * 5;
      bus.speed = Math.max(15, Math.min(65, Math.round(bus.speed + speedVariance)));
      
      // Occupancy changes slightly
      if (Math.random() > 0.7) {
        let change = Math.floor(Math.random() * 5) - 2;
        bus.occupancy = Math.max(2, Math.min(bus.capacity, bus.occupancy + change));
      }

      // Base step size
      let step = 0.05;
      // Delay factors
      if (transitState.weatherCondition === 'rain') step *= 0.8;
      if (transitState.weatherCondition === 'snow') step *= 0.6;
      if (transitState.trafficDelay > 0) step *= (1 / (1 + (transitState.trafficDelay / 10)));

      bus.progress += step;

      // Check segment transition
      if (bus.progress >= 1.0) {
        bus.progress = 0;
        
        // Go to next stop
        if (route.isCircular) {
          bus.positionIndex = (bus.positionIndex + 1) % route.stops.length;
        } else {
          bus.positionIndex += bus.direction;
          
          // Rebound if terminal reached
          if (bus.positionIndex >= route.stops.length - 1) {
            bus.positionIndex = route.stops.length - 1;
            bus.direction = -1;
          } else if (bus.positionIndex <= 0) {
            bus.positionIndex = 0;
            bus.direction = 1;
          }
        }
      }
    });

    // Update map overlays
    updateBusMarkers();
    
    // Live update inspectors and listings
    if (transitState.selectedBusId) {
      selectBus(transitState.selectedBusId);
    }
    
    updateSchedulesTable();
    updateDashboardMetrics();
  }, 2500);
}

/* ==========================================
   5. ROUTE OPTIMIZATION ENGINE (DIJKSTRA)
   ========================================== */
function optimizeRoute(startStopId, endStopId, criteria = 'fastest') {
  if (startStopId === endStopId) {
    return { status: 'error', message: 'Starting point and Destination cannot be the same.' };
  }

  const dist = {};
  const prev = {};
  const viaRoute = {}; // Track which route was used to reach node
  const queue = new Set();

  // Initialize
  Object.keys(stops).forEach(stopId => {
    dist[stopId] = Infinity;
    prev[stopId] = null;
    viaRoute[stopId] = null;
    queue.add(stopId);
  });

  dist[startStopId] = 0;

  while (queue.size > 0) {
    // Find node with minimum distance in queue
    let u = null;
    let minDist = Infinity;
    queue.forEach(node => {
      if (dist[node] < minDist) {
        minDist = dist[node];
        u = node;
      }
    });

    if (u === null || dist[u] === Infinity) break;
    if (u === endStopId) break; // Reached goal

    queue.delete(u);

    // Scan neighbors
    const neighbors = networkGraph[u] || {};
    Object.keys(neighbors).forEach(v => {
      if (!queue.has(v)) return; // Already processed

      const edges = neighbors[v];
      edges.forEach(edge => {
        // Calculate dynamic edge weight (travel time in minutes)
        let weight = getEdgeWeight(u, v, edge.routeId);
        
        // Apply transfer penalty
        let transferPenalty = 0;
        if (prev[u] && viaRoute[u] !== edge.routeId) {
          // If switching to another route, add a transfer penalty wait time (e.g. 5 minutes)
          transferPenalty = 5.0;
        }

        // Adjust for special criteria
        if (criteria === 'shortest') {
          // Minimize physical distance
          weight = edge.distance;
        } else if (criteria === 'transfers') {
          // Strongly weight transfers
          weight = 1 + (transferPenalty * 10);
        } else {
          // Fastest (default): time + transfer wait
          weight += transferPenalty;
        }

        const alt = dist[u] + weight;
        if (alt < dist[v]) {
          dist[v] = alt;
          prev[v] = u;
          viaRoute[v] = edge.routeId;
        }
      });
    });
  }

  // Reconstruct path
  if (dist[endStopId] === Infinity) {
    return { status: 'error', message: 'No route found between selected stops.' };
  }

  const path = [];
  let curr = endStopId;
  while (curr !== null) {
    path.unshift(curr);
    curr = prev[curr];
  }

  // Format steps/instructions
  const instructions = [];
  let totalDuration = 0;
  let totalDistance = 0;
  let transfers = 0;
  let currentSegment = null;

  for (let i = 0; i < path.length - 1; i++) {
    const u = path[i];
    const v = path[i+1];
    const routeId = viaRoute[v];
    const route = routes[routeId];

    const edges = networkGraph[u][v] || [];
    const edge = edges.find(e => e.routeId === routeId);
    
    // Add real-time dynamic weights
    const segmentTime = getEdgeWeight(u, v, routeId);

    totalDuration += segmentTime;
    totalDistance += edge.distance;

    // Detect transfer
    if (currentSegment && currentSegment.routeId !== routeId) {
      transfers++;
      instructions.push({
        type: 'transfer',
        fromRoute: currentSegment.routeId,
        toRoute: routeId,
        stopId: u,
        stopName: stops[u].name,
        time: 5.0 // Wait time
      });
      totalDuration += 5.0; // Add transfer overhead
    }

    if (!currentSegment || currentSegment.routeId !== routeId) {
      if (currentSegment) {
        // Close previous segment
        instructions.push(currentSegment);
      }
      currentSegment = {
        type: 'ride',
        routeId: routeId,
        routeName: route.name,
        routeColor: route.color,
        shortName: route.shortName,
        startStop: u,
        startStopName: stops[u].name,
        endStop: v,
        endStopName: stops[v].name,
        stopsCount: 1,
        duration: segmentTime,
        stopsTraversed: [stops[u].name, stops[v].name]
      };
    } else {
      currentSegment.endStop = v;
      currentSegment.endStopName = stops[v].name;
      currentSegment.stopsCount++;
      currentSegment.duration += segmentTime;
      currentSegment.stopsTraversed.push(stops[v].name);
    }
  }

  if (currentSegment) {
    instructions.push(currentSegment);
  }

  return {
    status: 'success',
    path: path,
    totalDuration: Math.round(totalDuration),
    totalDistance: parseFloat(totalDistance.toFixed(2)),
    transfers: transfers,
    instructions: instructions
  };
}

function handleRouteSearch() {
  const origin = document.getElementById('opt-origin').value;
  const destination = document.getElementById('opt-destination').value;
  const criteria = document.querySelector('input[name="opt-criteria"]:checked').value;

  const result = optimizeRoute(origin, destination, criteria);
  const resultsContainer = document.getElementById('optimization-results');
  
  // Clear previous overlays
  if (activeOptimizationOverlay) {
    map.removeLayer(activeOptimizationOverlay);
    activeOptimizationOverlay = null;
  }

  if (result.status === 'error') {
    resultsContainer.innerHTML = `
      <div class="p-4 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex gap-3">
        <i class="fas fa-exclamation-triangle mt-1"></i>
        <span>${result.message}</span>
      </div>
    `;
    return;
  }

  // Draw optimized path on map
  const pathCoords = result.path.map(stopId => [stops[stopId].lat, stops[stopId].lng]);
  activeOptimizationOverlay = L.polyline(pathCoords, {
    color: '#FFFFFF',
    weight: 6,
    opacity: 0.9,
    dashArray: '10, 10',
    className: 'optimized-path-overlay'
  }).addTo(map);

  // Zoom map to fit path bounds
  map.fitBounds(activeOptimizationOverlay.getBounds(), { padding: [50, 50] });

  // Render text instructions
  let html = `
    <div class="p-4 rounded-lg bg-indigo-950/30 border border-indigo-500/20 mb-4">
      <div class="flex items-center justify-between mb-3 border-b border-white/5 pb-2">
        <span class="text-slate-400 text-xs uppercase tracking-wider font-semibold">Optimized Path</span>
        <span class="text-[10px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded font-bold uppercase">${criteria}</span>
      </div>
      <div class="grid grid-cols-3 gap-3 text-center">
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDuration} <span class="text-xs text-slate-400">min</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Travel Time</div>
        </div>
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDistance} <span class="text-xs text-slate-400">km</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Distance</div>
        </div>
        <div>
          <div class="text-xl font-bold text-white">${result.transfers}</div>
          <div class="text-[10px] text-slate-500 uppercase">Transfers</div>
        </div>
      </div>
    </div>
    
    <div class="space-y-4">
  `;

  result.instructions.forEach((step, idx) => {
    if (step.type === 'ride') {
      const r = routes[step.routeId];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: ${step.routeColor}; border-color: ${step.routeColor}"></div>
          <div class="flex items-center gap-2 mb-1">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${step.routeColor}">
              ${step.shortName}
            </span>
            <span class="text-xs font-semibold text-slate-200">Board at ${step.startStopName}</span>
          </div>
          <div class="text-sm text-white font-medium">${step.routeName}</div>
          <div class="text-[11px] text-slate-400 mt-1 flex items-center gap-3">
            <span><i class="far fa-clock mr-1"></i>~${Math.round(step.duration)} min</span>
            <span><i class="fas fa-list-ul mr-1"></i>${step.stopsCount} stops</span>
          </div>
          
          <div class="mt-2 bg-slate-900/40 border border-white/5 rounded p-2 text-[11px] text-slate-400 hidden" id="substops-${idx}">
            <strong class="text-slate-300 block mb-1">Stop List:</strong>
            ${step.stopsTraversed.join(' &rarr; ')}
          </div>
          <button onclick="document.getElementById('substops-${idx}').classList.toggle('hidden')" class="text-[10px] text-indigo-400 hover:text-indigo-300 mt-1 focus:outline-none">
            Toggle intermediate stops
          </button>
        </div>
      `;
    } else if (step.type === 'transfer') {
      const fromR = routes[step.fromRoute];
      const toR = routes[step.toRoute];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: #A78BFA"></div>
          <div class="flex items-center gap-2 text-xs font-semibold text-indigo-300 mb-1">
            <i class="fas fa-exchange-alt"></i>
            <span>Transfer Point: ${step.stopName}</span>
          </div>
          <div class="text-[11px] text-slate-400">
            De-board <span class="text-white font-medium">${fromR.shortName}</span> and transfer to 
            <span class="text-white font-medium">${toR.shortName}</span>
          </div>
          <div class="text-[10px] text-emerald-400 mt-1">
            <i class="far fa-clock mr-1"></i>Estimated transfer wait: ~${step.time} min
          </div>
        </div>
      `;
    }
  });

  // End destination
  const lastStop = stops[result.path[result.path.length - 1]];
  html += `
      <div class="timeline-item">
        <div class="timeline-dot" style="background-color: #10B981"></div>
        <div class="text-xs font-bold text-emerald-400">Arrive at Destination</div>
        <div class="text-sm font-semibold text-white">${lastStop.name}</div>
      </div>
    </div>
  `;

  resultsContainer.innerHTML = html;
}

/* ==========================================
   6. SCHEDULES & SCHEDULE TABLE GENERATION
   ========================================== */
function updateSchedulesTable() {
  const tbody = document.getElementById('schedules-tbody');
  if (!tbody) return;

  tbody.innerHTML = '';
  const searchVal = document.getElementById('sched-search').value.toLowerCase();

  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    if (searchVal && !route.name.toLowerCase().includes(searchVal) && !route.shortName.toLowerCase().includes(searchVal)) {
      return;
    }

    const routeBuses = buses.filter(b => b.routeId === routeId);
    const activeCount = routeBuses.filter(b => b.status === 'active').length;
    const isOffline = activeCount === 0;

    let statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Operational</span>`;
    if (isOffline) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">Out of Service</span>`;
    } else if (transitState.trafficDelay > 5) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Minor Delays</span>`;
    }

    // Determine upcoming countdown for main station (Central)
    let countdownStr = 'N/A';
    if (!isOffline) {
      const centralIdx = route.stops.indexOf('central');
      if (centralIdx !== -1) {
        // Find nearest bus heading to central
        let minEta = Infinity;
        routeBuses.forEach(b => {
          if (b.status !== 'active') return;

          let diff = centralIdx - b.positionIndex;
          if (diff < 0 && route.isCircular) diff += route.stops.length;
          
          let eta = 0;
          if (diff > 0) {
            eta = Math.round(diff * 4.5 + (1 - b.progress) * 4);
          } else if (diff === 0) {
            eta = Math.round((1 - b.progress) * 4);
          } else {
            eta = Math.round((route.stops.length - b.positionIndex + centralIdx) * 4.5);
          }
          if (eta < minEta) minEta = eta;
        });
        
        countdownStr = minEta <= 1 ? 'Arriving' : `${minEta} min`;
      }
    }

    const row = document.createElement('tr');
    row.className = 'border-b border-white/5 hover:bg-white/[0.02] transition-colors';
    row.innerHTML = `
      <td class="px-4 py-3.5 flex items-center gap-3">
        <span class="px-2 py-1 rounded text-xs font-bold text-white shadow-md" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <div class="text-sm font-semibold text-white">${route.name}</div>
      </td>
      <td class="px-4 py-3.5 text-slate-300 text-sm">
        ${stops[route.stops[0]].name} &rarr; ${stops[route.stops[route.stops.length - 1]].name}
      </td>
      <td class="px-4 py-3.5 text-center text-sm font-semibold text-white">
        ${countdownStr === 'Arriving' ? '<span class="text-emerald-400 animate-pulse font-bold">Arriving</span>' : countdownStr}
      </td>
      <td class="px-4 py-3.5 text-center text-slate-300 text-sm">
        ${activeCount}
      </td>
      <td class="px-4 py-3.5 text-right">
        ${statusPill}
      </td>
    `;
    tbody.appendChild(row);
  });
}

/* ==========================================
   7. DASHBOARD METRICS CALCULATION
   ========================================== */
function updateDashboardMetrics() {
  const activeBuses = buses.filter(b => b.status === 'active');
  const brokenBuses = buses.filter(b => b.status === 'broken');

  // 1. Fleet count
  document.getElementById('dash-active-count').innerText = activeBuses.length;
  document.getElementById('dash-total-count').innerText = buses.length;

  // 2. Average ETA
  // Compute average of next arrival times for all stops served by active buses
  let etas = [];
  buses.forEach(b => {
    if (b.status !== 'active') return;
    let baseEta = Math.round((1 - b.progress) * 4);
    etas.push(baseEta + transitState.trafficDelay);
  });
  const avgEta = etas.length > 0 ? Math.round(etas.reduce((a, b) => a + b, 0) / etas.length) : 0;
  document.getElementById('dash-avg-eta').innerText = `${avgEta} min`;

  // 3. System Load (Average Occupancy)
  let totalOccupancy = activeBuses.reduce((sum, b) => sum + b.occupancy, 0);
  let totalCapacity = activeBuses.reduce((sum, b) => sum + b.capacity, 0);
  const sysLoad = totalCapacity > 0 ? Math.round((totalOccupancy / totalCapacity) * 100) : 0;
  document.getElementById('dash-sys-load').innerText = `${sysLoad}%`;

  // 4. Active Alerts
  document.getElementById('dash-alert-count').innerText = transitState.activeAlerts.length;

  // Populate Alert Marquee bar
  const alertMarqueeContent = document.getElementById('alert-marquee-text');
  if (alertMarqueeContent) {
    if (transitState.activeAlerts.length > 0) {
      alertMarqueeContent.innerHTML = transitState.activeAlerts.map(a => `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-exclamation-triangle text-amber-400"></i>
          <span>${a.text}</span>
        </span>
      `).join('');
    } else {
      alertMarqueeContent.innerHTML = `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-check-circle text-emerald-400"></i>
          <span>All lines running on time. Weather: ${transitState.weatherCondition.toUpperCase()}. No service alerts.</span>
        </span>
      `;
    }
  }

  // Build Recent Alerts list in dashboard
  const alertsList = document.getElementById('dash-alerts-list');
  if (alertsList) {
    alertsList.innerHTML = '';
    if (transitState.activeAlerts.length === 0) {
      alertsList.innerHTML = `
        <div class="text-sm text-slate-500 italic p-4 text-center">
          No service disruptions or warnings reported.
        </div>
      `;
    } else {
      transitState.activeAlerts.forEach(alert => {
        const item = document.createElement('div');
        item.className = 'p-3 rounded bg-slate-900/60 border-l-4 border-amber-500 flex gap-3 text-sm';
        item.innerHTML = `
          <i class="fas fa-exclamation-circle text-amber-500 mt-0.5"></i>
          <div>
            <div class="font-semibold text-white">${alert.text}</div>
            <div class="text-[10px] text-slate-500 mt-0.5">Reported: Just Now</div>
          </div>
        `;
        alertsList.appendChild(item);
      });
    }
  }

  // Populate Fleet Health in Dashboard
  const fleetGrid = document.getElementById('dash-fleet-grid');
  if (fleetGrid) {
    fleetGrid.innerHTML = '';
    buses.forEach(b => {
      const route = routes[b.routeId];
      const isBroken = b.status === 'broken';
      const capPct = Math.round((b.occupancy / b.capacity) * 100);
      
      let statusColor = 'bg-emerald-500 shadow-[0_0_8px_#10B981]';
      if (isBroken) statusColor = 'bg-rose-500 shadow-[0_0_8px_#EF4444]';
      else if (capPct > 80) statusColor = 'bg-yellow-500 shadow-[0_0_8px_#F59E0B]';

      const card = document.createElement('div');
      card.className = 'glass-panel p-3.5 rounded-lg flex flex-col gap-3 border border-white/5 transition-all duration-300 hover:border-white/10 hover:shadow-lg';
      card.innerHTML = `
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-2.5 h-2.5 rounded-full ${statusColor}"></div>
            <div>
              <div class="text-sm font-bold text-white flex items-center gap-2">
                <span>${b.id}</span>
                <span class="px-1.5 py-0.2 bg-white/10 text-white rounded text-[8px] font-semibold">${route.shortName}</span>
              </div>
              <div class="text-[10px] text-slate-400 uppercase font-medium mt-0.5">${b.driver}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs font-semibold text-white">${capPct}% Occupied</div>
            <div class="text-[10px] text-slate-400 mt-0.5">${b.speed} km/h</div>
          </div>
        </div>
        <div class="space-y-1">
          <div class="progress-bar-bg w-full">
            <div class="progress-bar-fill" style="width: ${capPct}%; background-color: ${isBroken ? '#EF4444' : route.color}; box-shadow: 0 0 6px ${isBroken ? '#EF4444' : route.color}80;"></div>
          </div>
        </div>
      `;
      fleetGrid.appendChild(card);
    });
  }

  // 5. Update Load Chart
  updateDashboardChart(sysLoad);
}

function updateDashboardChart(currentLoad) {
  const chartEl = document.getElementById('dashboard-load-chart');
  if (!chartEl) return;

  // Append new load, remove oldest
  transitState.systemLoadHistory.push(currentLoad);
  if (transitState.systemLoadHistory.length > 12) {
    transitState.systemLoadHistory.shift();
  }

  chartEl.innerHTML = '';
  
  transitState.systemLoadHistory.forEach((val, idx) => {
    // Generate label: e.g. "Now", or "-10m", "-20m", etc.
    const diffMin = (12 - 1 - idx) * 10;
    const label = diffMin === 0 ? 'Now' : `-${diffMin}m`;

    const barContainer = document.createElement('div');
    barContainer.className = 'chart-bar-container';
    
    // Choose color gradient based on value
    let fromColor = 'rgba(99, 102, 241, 0.15)';
    let toColor = '#6366F1'; // Accent indigo
    if (val > 80) {
      fromColor = 'rgba(239, 68, 68, 0.15)';
      toColor = '#EF4444'; // Red
    } else if (val > 55) {
      fromColor = 'rgba(245, 158, 11, 0.15)';
      toColor = '#F59E0B'; // Amber
    }

    barContainer.innerHTML = `
      <div class="chart-tooltip">
        <span class="font-bold text-white">${val}% Load</span>
        <span class="text-slate-400 block">${label}</span>
      </div>
      <div class="chart-bar" style="height: ${Math.max(10, val)}%; background: linear-gradient(to top, ${fromColor} 0%, ${toColor} 100%); box-shadow: 0 0 10px ${toColor}25;"></div>
    `;
    chartEl.appendChild(barContainer);
  });
}

/* ==========================================
   8. ADMIN INTERFACES & INPUT EVENT LISTENERS
   ========================================== */
function setupEventListeners() {
  // Optimization Search Trigger
  const optSubmit = document.getElementById('opt-find-route');
  if (optSubmit) {
    optSubmit.addEventListener('click', handleRouteSearch);
  }

  // Schedules Search Trigger
  const schedSearch = document.getElementById('sched-search');
  if (schedSearch) {
    schedSearch.addEventListener('input', updateSchedulesTable);
  }

  // Admin Controls
  // 1. Weather dropdown
  const weatherSelect = document.getElementById('admin-weather');
  if (weatherSelect) {
    weatherSelect.addEventListener('change', (e) => {
      transitState.weatherCondition = e.target.value;
      addNotification(`Weather changed to ${e.target.value.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 2. Traffic slider
  const trafficSlider = document.getElementById('admin-traffic');
  const trafficVal = document.getElementById('admin-traffic-value');
  if (trafficSlider && trafficVal) {
    trafficSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value);
      transitState.trafficDelay = val;
      trafficVal.innerText = `${val}m`;
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 3. Inject breakdown
  const busDropdown = document.getElementById('admin-bus-dropdown');
  const breakdownBtn = document.getElementById('admin-trigger-breakdown');
  if (busDropdown && breakdownBtn) {
    // Populate dropdown with active buses
    const updateDropdown = () => {
      busDropdown.innerHTML = '';
      buses.forEach(b => {
        const option = document.createElement('option');
        option.value = b.id;
        option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
        busDropdown.appendChild(option);
      });
    };
    
    updateDropdown();

    breakdownBtn.addEventListener('click', () => {
      const selectedBusId = busDropdown.value;
      const bus = buses.find(b => b.id === selectedBusId);
      if (!bus) return;

      if (bus.status === 'active') {
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        // Add to active alerts
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        bus.status = 'active';
        bus.speed = 30;
        bus.occupancy = Math.floor(Math.random() * 20) + 10;
        addNotification(`RESOLVED: Bus ${bus.id} resolved failure and rejoined network.`, 'success');
        // Remove from alerts
        transitState.activeAlerts = transitState.activeAlerts.filter(
          a => !a.text.includes(`${routes[bus.routeId].shortName} line due to vehicle breakdown`)
        );
      }
      
      updateDropdown();
      buildNetworkGraph(); // Recompile edges
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Inject alert
  const alertInput = document.getElementById('admin-alert-text');
  const alertBtn = document.getElementById('admin-submit-alert');
  const clearAlertsBtn = document.getElementById('admin-clear-alerts');
  if (alertInput && alertBtn && clearAlertsBtn) {
    alertBtn.addEventListener('click', () => {
      const text = alertInput.value.trim();
      if (!text) return;

      transitState.activeAlerts.push({
        id: Date.now(),
        type: 'warning',
        text: text
      });
      alertInput.value = '';
      addNotification(`New alert broadcated to system billboard.`);
      updateDashboardMetrics();
    });

    clearAlertsBtn.addEventListener('click', () => {
      transitState.activeAlerts = [];
      addNotification(`Cleared all active service announcements.`);
      updateDashboardMetrics();
    });
  }

  // Quick Dispatch Actions
  // 1. Weather toggle
  const btnQuickWeather = document.getElementById('quick-action-weather');
  if (btnQuickWeather) {
    btnQuickWeather.addEventListener('click', () => {
      const conditions = ['clear', 'rain', 'snow'];
      const nextIndex = (conditions.indexOf(transitState.weatherCondition) + 1) % conditions.length;
      const nextCondition = conditions[nextIndex];
      transitState.weatherCondition = nextCondition;

      // Sync with Admin Console dropdown
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = nextCondition;

      addNotification(`Weather changed to ${nextCondition.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 2. Traffic toggle
  const btnQuickTraffic = document.getElementById('quick-action-traffic');
  if (btnQuickTraffic) {
    btnQuickTraffic.addEventListener('click', () => {
      const delays = [0, 5, 10, 15];
      const nextIndex = (delays.indexOf(transitState.trafficDelay) + 1) % delays.length;
      const nextDelay = delays[nextIndex];
      transitState.trafficDelay = nextDelay;

      // Sync with Admin Console controls
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = nextDelay;
      if (trafficVal) trafficVal.innerText = `${nextDelay}m`;

      addNotification(`Traffic delay margin set to +${nextDelay} min between stops.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 3. Disruption toggle (mechanical breakdown)
  const btnQuickDisruption = document.getElementById('quick-action-disruption');
  if (btnQuickDisruption) {
    btnQuickDisruption.addEventListener('click', () => {
      const activeBuses = buses.filter(b => b.status === 'active');
      if (activeBuses.length > 0) {
        const bus = activeBuses[Math.floor(Math.random() * activeBuses.length)];
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        const brokenBus = buses.find(b => b.status === 'broken');
        if (brokenBus) {
          brokenBus.status = 'active';
          brokenBus.speed = 30;
          brokenBus.occupancy = Math.floor(Math.random() * 20) + 10;
          addNotification(`RESOLVED: Bus ${brokenBus.id} resolved failure and rejoined network.`, 'success');
          transitState.activeAlerts = transitState.activeAlerts.filter(
            a => !a.text.includes(`${routes[brokenBus.routeId].shortName} line due to vehicle breakdown`)
          );
        }
      }

      // Sync Admin dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Reset Network systems
  const btnQuickReset = document.getElementById('quick-action-reset');
  if (btnQuickReset) {
    btnQuickReset.addEventListener('click', () => {
      // Reset weather
      transitState.weatherCondition = 'clear';
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = 'clear';

      // Reset traffic
      transitState.trafficDelay = 0;
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = 0;
      if (trafficVal) trafficVal.innerText = '0m';

      // Repair all broken buses
      buses.forEach(bus => {
        if (bus.status === 'broken') {
          bus.status = 'active';
          bus.speed = 30;
          bus.occupancy = Math.floor(Math.random() * 20) + 10;
        }
      });

      // Clear alerts
      transitState.activeAlerts = [];

      // Sync dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }

      addNotification(`Network reset. Weather: CLEAR, Delays: NONE, Fleet status: OPERATIONAL.`, 'success');
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }
}

// Side notification drawer helper
function addNotification(message, type = 'info') {
  const container = document.getElementById('notification-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'glass-panel p-3.5 rounded-lg border flex gap-3 text-sm animate-fade-in shadow-lg w-72 mb-3 transform translate-x-12 opacity-0 transition-all duration-300';
  
  let icon = '<i class="fas fa-info-circle text-indigo-400"></i>';
  let border = 'border-indigo-500/30';
  if (type === 'danger') {
    icon = '<i class="fas fa-times-circle text-rose-500"></i>';
    border = 'border-rose-500/30';
  } else if (type === 'success') {
    icon = '<i class="fas fa-check-circle text-emerald-400"></i>';
    border = 'border-emerald-500/30';
  }

  toast.classList.add(border);
  toast.innerHTML = `
    <div class="mt-0.5">${icon}</div>
    <div class="flex-1">
      <div class="font-semibold text-white">System Advisory</div>
      <div class="text-slate-300 text-xs mt-0.5">${message}</div>
    </div>
  `;

  container.appendChild(toast);
  
  // Animate in
  setTimeout(() => {
    toast.classList.remove('translate-x-12', 'opacity-0');
  }, 50);

  // Remove after 4 seconds
  setTimeout(() => {
    toast.classList.add('translate-x-12', 'opacity-0');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4500);
}
// Metroville Transit Network - Core Logic & Telemetry Simulation
document.addEventListener('DOMContentLoaded', () => {
  // Initialize SPA navigation
  setupNavigation();

  // Initialize transit data
  initTransitNetwork();

  // Initialize Map
  initMap();

  // Start Simulation Loop
  startSimulation();

  // Setup UI Event Listeners
  setupEventListeners();

  // Initial dashboard update
  updateDashboardMetrics();
});

/* ==========================================
   1. TRANSIT NETWORK CONFIGURATION & STATE
   ========================================== */
let stops = {};
let routes = {};
let buses = [];
let networkGraph = {}; // Graph structure for Dijkstra: { stopId: { neighborStopId: { routeId: '...', baseWeight: 10 } } }
let map = null;
let stopMarkers = {};
let busMarkers = {};
let routeLines = {};
let activeOptimizationOverlay = null;

// Global transit modifiers (controlled by Admin panel)
let transitState = {
  trafficDelay: 0,      // Extra minutes per segment
  weatherCondition: 'clear', // 'clear', 'rain', 'snow'
  activeAlerts: [
    { id: 1, type: 'info', text: 'Welcome to Metroville Live Transit Tracker. Service running normally.' }
  ],
  selectedBusId: null,
  selectedStopId: null,
  systemLoadHistory: [38, 45, 52, 49, 58, 67, 72, 60, 52, 48, 44] // Historical points, 12th will be active value
};

function initTransitNetwork() {
  // Define stops with coordinates (Centered around a mock city grid in New York region)
  stops = {
    'central': { id: 'central', name: 'Central Grand Terminal', lat: 40.7300, lng: -73.9900, type: 'major' },
    'innovation': { id: 'innovation', name: 'Innovation Hub (Tech Park)', lat: 40.7580, lng: -73.9820, type: 'major' },
    'gateway': { id: 'gateway', name: 'Gateway Junction', lat: 40.7620, lng: -73.9600, type: 'transfer' },
    'airport': { id: 'airport', name: 'Airport Express Terminal', lat: 40.7420, lng: -73.9350, type: 'major' },
    'plaza': { id: 'plaza', name: 'Grand Plaza Mall', lat: 40.7080, lng: -73.9720, type: 'standard' },
    'university': { id: 'university', name: 'University Campus', lat: 40.6980, lng: -74.0100, type: 'major' },
    'marina': { id: 'marina', name: 'Coastal Marina & Waterfront', lat: 40.7250, lng: -74.0250, type: 'standard' },
    'heights': { id: 'heights', name: 'Sunset Heights Suburbs', lat: 40.7550, lng: -74.0180, type: 'standard' }
  };

  // Define transit routes with stop sequences
  routes = {
    'red': {
      id: 'red',
      name: 'Route 101 - Coast-to-Air Express',
      shortName: 'R101',
      color: '#F43F5E', // Rose/Red
      tailwindColor: 'rose-500',
      stops: ['marina', 'university', 'central', 'airport'],
      isCircular: false
    },
    'blue': {
      id: 'blue',
      name: 'Route 202 - Northern Hub Connector',
      shortName: 'B202',
      color: '#3B82F6', // Blue
      tailwindColor: 'blue-500',
      stops: ['heights', 'marina', 'central', 'gateway', 'innovation'],
      isCircular: false
    },
    'green': {
      id: 'green',
      name: 'Route 303 - Tech & Campus Link',
      shortName: 'G303',
      color: '#10B981', // Emerald/Green
      tailwindColor: 'emerald-500',
      stops: ['university', 'plaza', 'central', 'innovation'],
      isCircular: false
    },
    'gold': {
      id: 'gold',
      name: 'Route 404 - Circular Beltway',
      shortName: 'Y404',
      color: '#F59E0B', // Amber/Gold
      tailwindColor: 'amber-500',
      stops: ['central', 'gateway', 'airport', 'plaza', 'university', 'marina', 'central'],
      isCircular: true
    }
  };

  // Define simulated buses
  buses = [
    { id: 'B-101', routeId: 'red', positionIndex: 0, progress: 0.1, speed: 32, capacity: 55, occupancy: 12, direction: 1, status: 'active', driver: 'Marcus Vance' },
    { id: 'B-102', routeId: 'red', positionIndex: 2, progress: 0.5, speed: 28, capacity: 55, occupancy: 42, direction: -1, status: 'active', driver: 'Sarah Connor' },
    { id: 'B-201', routeId: 'blue', positionIndex: 1, progress: 0.7, speed: 35, capacity: 48, occupancy: 22, direction: 1, status: 'active', driver: 'Elena Rostova' },
    { id: 'B-202', routeId: 'blue', positionIndex: 3, progress: 0.2, speed: 30, capacity: 48, occupancy: 8, direction: -1, status: 'active', driver: 'David Kim' },
    { id: 'B-301', routeId: 'green', positionIndex: 0, progress: 0.9, speed: 25, capacity: 60, occupancy: 51, direction: 1, status: 'active', driver: 'Lando Calrissian' },
    { id: 'B-401', routeId: 'gold', positionIndex: 1, progress: 0.4, speed: 40, capacity: 70, occupancy: 35, direction: 1, status: 'active', driver: 'Winston Churchill' },
    { id: 'B-402', routeId: 'gold', positionIndex: 4, progress: 0.8, speed: 38, capacity: 70, occupancy: 62, direction: 1, status: 'active', driver: 'Amelia Earhart' }
  ];

  // Build Graph for Dijkstra
  buildNetworkGraph();
}

// Graph Builder for Pathfinding
function buildNetworkGraph() {
  networkGraph = {};
  
  // Initialize empty nodes
  Object.keys(stops).forEach(stopId => {
    networkGraph[stopId] = {};
  });

  // Calculate straight line distance (rough weight)
  function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radius of the earth in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c; // Distance in km
  }

  // Traverse routes to build edges
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeStops = route.stops;

    for (let i = 0; i < routeStops.length - 1; i++) {
      const u = routeStops[i];
      const v = routeStops[i+1];
      
      const s1 = stops[u];
      const s2 = stops[v];
      const dist = getDistance(s1.lat, s1.lng, s2.lat, s2.lng);
      
      // Base travel time in minutes: ~1.5 min per km + 1 min overhead
      const baseTime = (dist * 1.5) + 1.2;

      // Add edge u -> v
      if (!networkGraph[u][v]) networkGraph[u][v] = [];
      networkGraph[u][v].push({
        routeId: routeId,
        baseTime: baseTime,
        distance: dist
      });

      // If linear route, add edge v -> u
      if (!route.isCircular) {
        if (!networkGraph[v][u]) networkGraph[v][u] = [];
        networkGraph[v][u].push({
          routeId: routeId,
          baseTime: baseTime,
          distance: dist
        });
      }
    }
  });
}

// Get cost of edge taking current traffic/weather/status into account
function getEdgeWeight(u, v, routeId) {
  // Find the edge config
  const edges = networkGraph[u][v] || [];
  const edge = edges.find(e => e.routeId === routeId);
  if (!edge) return Infinity;

  // Check if route or bus breakdown affects this
  const activeBusesOnRoute = buses.filter(b => b.routeId === routeId && b.status === 'active');
  if (activeBusesOnRoute.length === 0) {
    return Infinity; // Line down!
  }

  // Calculate modifier
  let multiplier = 1.0;
  if (transitState.weatherCondition === 'rain') multiplier = 1.25;
  if (transitState.weatherCondition === 'snow') multiplier = 1.6;

  // Add traffic delay
  const trafficPenalty = transitState.trafficDelay;

  return (edge.baseTime * multiplier) + trafficPenalty;
}

/* ==========================================
   2. SINGLE PAGE APPLICATION ROUTING
   ========================================== */
function setupNavigation() {
  const navLinks = document.querySelectorAll('.nav-link');
  const pages = document.querySelectorAll('.page-view');

  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Update Nav active states
      navLinks.forEach(l => l.classList.remove('nav-link-active'));
      link.classList.add('nav-link-active');

      // Update Pages visibility
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      // Special action if transitioning to Map
      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });

  // Mobile Bottom bar support
  const mobileNavLinks = document.querySelectorAll('.mobile-nav-link');
  mobileNavLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetPageId = link.getAttribute('data-target');

      // Sync active state in mobile links
      mobileNavLinks.forEach(l => {
        l.classList.remove('text-indigo-400');
        l.classList.add('text-slate-400');
      });
      link.classList.remove('text-slate-400');
      link.classList.add('text-indigo-400');

      // Sync with sidebar selection
      const matchingSidebarLink = document.querySelector(`.nav-link[data-target="${targetPageId}"]`);
      if (matchingSidebarLink) {
        navLinks.forEach(l => l.classList.remove('nav-link-active'));
        matchingSidebarLink.classList.add('nav-link-active');
      }

      // Toggle views
      pages.forEach(page => {
        page.classList.remove('active');
        if (page.id === targetPageId) {
          page.classList.add('active');
        }
      });

      if (targetPageId === 'map-view' && map) {
        setTimeout(() => {
          map.invalidateSize();
        }, 100);
      }
    });
  });
}

/* ==========================================
   3. LEAFLET MAP HANDLER
   ========================================== */
function initMap() {
  // Center around mock city coords
  map = L.map('leaflet-map-container', {
    zoomControl: false,
    maxBounds: [
      [40.6700, -74.0600], // South-West limit
      [40.7900, -73.9000]  // North-East limit
    ]
  }).setView([40.7300, -73.9850], 13);

  // Custom Zoom Control at bottom right
  L.control.zoom({
    position: 'bottomright'
  }).addTo(map);

  // CartoDB Dark Matter tile layer for an extremely premium futuristic dashboard style
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(map);

  // Add stop markers
  Object.keys(stops).forEach(stopId => {
    const stop = stops[stopId];
    
    // Custom DivIcon for standard/major stops
    const size = stop.type === 'major' ? 14 : 10;
    const border = stop.type === 'major' ? 'border-2 border-indigo-400' : 'border border-slate-400';
    const color = stop.type === 'major' ? 'bg-indigo-950' : 'bg-slate-900';
    
    const stopIcon = L.divIcon({
      html: `<div class="stop-marker-icon w-full h-full rounded-full ${border} ${color}"></div>`,
      className: 'stop-leaflet-icon',
      iconSize: [size, size],
      iconAnchor: [size/2, size/2]
    });

    const marker = L.marker([stop.lat, stop.lng], { icon: stopIcon })
      .addTo(map)
      .bindPopup(createStopPopupHTML(stop));

    marker.on('click', () => {
      selectStop(stop.id);
    });

    stopMarkers[stopId] = marker;
  });

  // Draw routes as custom colored polyline overlays
  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    const routeCoordinates = route.stops.map(stopId => [stops[stopId].lat, stops[stopId].lng]);

    // Create polyline with shadow logic
    const routeLine = L.polyline(routeCoordinates, {
      color: route.color,
      weight: 4,
      opacity: 0.75,
      className: 'route-line-overlay'
    }).addTo(map);

    routeLines[routeId] = routeLine;
  });

  // Render initial buses
  updateBusMarkers();
}

function updateBusMarkers() {
  buses.forEach(bus => {
    const route = routes[bus.routeId];
    const coords = getBusCoordinates(bus);

    if (bus.status === 'broken') {
      // Remove broken bus from map if exists
      if (busMarkers[bus.id]) {
        map.removeLayer(busMarkers[bus.id]);
        delete busMarkers[bus.id];
      }
      return;
    }

    const busIconHTML = `
      <div class="bus-marker-icon w-full h-full rounded-full flex items-center justify-center border-2 border-white shadow-lg text-white text-[9px] font-bold"
           style="background-color: ${route.color}; box-shadow: 0 0 10px ${route.color};">
        ${route.shortName}
      </div>
    `;

    const busIcon = L.divIcon({
      html: busIconHTML,
      className: 'bus-leaflet-icon',
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });

    if (busMarkers[bus.id]) {
      // Smoothly update position
      busMarkers[bus.id].setLatLng(coords);
      // Update popup content dynamically if open
      if (busMarkers[bus.id].isPopupOpen()) {
        busMarkers[bus.id].setPopupContent(createBusPopupHTML(bus));
      }
    } else {
      // Create new marker
      const marker = L.marker(coords, { icon: busIcon })
        .addTo(map)
        .bindPopup(createBusPopupHTML(bus));
      
      marker.on('click', () => {
        selectBus(bus.id);
      });

      busMarkers[bus.id] = marker;
    }
  });
}

function selectBus(busId) {
  transitState.selectedBusId = busId;
  const bus = buses.find(b => b.id === busId);
  if (!bus) return;

  const route = routes[bus.routeId];
  
  // Show side inspector panel (or modal on mobile)
  const inspector = document.getElementById('map-inspector');
  inspector.classList.remove('hidden');

  // Fill bus info
  document.getElementById('inspect-title').innerText = `Bus ${bus.id} - ${route.shortName}`;
  document.getElementById('inspect-route-name').innerText = route.name;
  document.getElementById('inspect-driver').innerText = bus.driver;
  document.getElementById('inspect-speed').innerText = `${bus.speed} km/h`;
  document.getElementById('inspect-occupancy').innerText = `${bus.occupancy} / ${bus.capacity} (${Math.round((bus.occupancy/bus.capacity)*100)}%)`;
  
  // Status Pill
  const statusEl = document.getElementById('inspect-status');
  statusEl.className = 'px-2 py-0.5 rounded text-xs font-semibold';
  if (bus.occupancy / bus.capacity > 0.8) {
    statusEl.innerText = 'High Occupancy';
    statusEl.classList.add('bg-red-500/20', 'text-red-300');
  } else if (bus.occupancy / bus.capacity > 0.5) {
    statusEl.innerText = 'Moderately Full';
    statusEl.classList.add('bg-yellow-500/20', 'text-yellow-300');
  } else {
    statusEl.innerText = 'Seats Available';
    statusEl.classList.add('bg-emerald-500/20', 'text-emerald-300');
  }

  // Populate Next stops checklist
  const stopListEl = document.getElementById('inspect-stops-list');
  stopListEl.innerHTML = '';
  
  let stopsToRender = [];
  if (route.isCircular) {
    stopsToRender = [...route.stops];
  } else {
    stopsToRender = bus.direction === 1 ? [...route.stops] : [...route.stops].reverse();
  }

  stopsToRender.forEach((stopId, index) => {
    const stopObj = stops[stopId];
    const isCompleted = bus.direction === 1 
      ? index < bus.positionIndex 
      : index < (route.stops.length - 1 - bus.positionIndex);
    
    const isCurrent = bus.direction === 1
      ? index === bus.positionIndex
      : index === (route.stops.length - 1 - bus.positionIndex);

    const li = document.createElement('li');
    li.className = 'flex items-center gap-3 text-sm py-1.5';
    
    let iconClass = 'far fa-circle text-slate-500';
    let textClass = 'text-slate-400';
    if (isCompleted) {
      iconClass = 'fas fa-check-circle text-indigo-500';
      textClass = 'line-through text-slate-500';
    } else if (isCurrent) {
      iconClass = 'fas fa-dot-circle text-emerald-400 animate-pulse';
      textClass = 'text-white font-semibold';
    }

    li.innerHTML = `
      <i class="${iconClass}"></i>
      <span class="${textClass}">${stopObj.name}</span>
      ${isCurrent ? '<span class="text-[9px] bg-emerald-500/20 text-emerald-300 px-1 py-0.5 rounded ml-auto">ARRIVING</span>' : ''}
    `;
    stopListEl.appendChild(li);
  });
}

function selectStop(stopId) {
  transitState.selectedStopId = stopId;
  const stop = stops[stopId];
  if (!stop) return;

  // Add highlight animation or filter side menu.
  // Update popup
  if (stopMarkers[stopId]) {
    stopMarkers[stopId].openPopup();
  }
}

// Compute linear interpolation for moving buses
function getBusCoordinates(bus) {
  const route = routes[bus.routeId];
  const stopIndexA = bus.positionIndex;
  
  let stopIndexB = stopIndexA + bus.direction;
  if (route.isCircular) {
    stopIndexB = (stopIndexA + 1) % route.stops.length;
  }

  const stopA = stops[route.stops[stopIndexA]];
  const stopB = stops[route.stops[stopIndexB]];

  if (!stopA || !stopB) return [40.7300, -73.9900]; // Fallback

  const lat = stopA.lat + (stopB.lat - stopA.lat) * bus.progress;
  const lng = stopA.lng + (stopB.lng - stopA.lng) * bus.progress;

  return [lat, lng];
}

// HTML Builders for Leaflet Popups
function createBusPopupHTML(bus) {
  const route = routes[bus.routeId];
  const nextStopId = route.isCircular 
    ? route.stops[(bus.positionIndex + 1) % route.stops.length]
    : route.stops[bus.positionIndex + bus.direction];
  const nextStop = stops[nextStopId] ? stops[nextStopId].name : 'Terminus';

  return `
    <div class="p-1 font-sans">
      <div class="flex items-center gap-2 mb-1.5">
        <span class="px-2 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <span class="font-bold text-white text-sm">${bus.id}</span>
      </div>
      <div class="text-[11px] text-slate-300 space-y-1">
        <div><strong class="text-slate-400">Driver:</strong> ${bus.driver}</div>
        <div><strong class="text-slate-400">Next Stop:</strong> ${nextStop}</div>
        <div><strong class="text-slate-400">Load:</strong> ${bus.occupancy}/${bus.capacity} pax</div>
        <div><strong class="text-slate-400">Speed:</strong> ${bus.speed} km/h</div>
      </div>
    </div>
  `;
}

function createStopPopupHTML(stop) {
  const linesServing = Object.keys(routes).filter(rId => routes[rId].stops.includes(stop.id));
  
  let linesHTML = linesServing.map(rId => {
    const r = routes[rId];
    return `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold text-white" style="background-color: ${r.color}">${r.shortName}</span>`;
  }).join(' ');

  // Fetch upcoming buses on this stop
  let upcomingHTML = '';
  const upcomingBuses = buses.filter(b => b.status === 'active' && routes[b.routeId].stops.includes(stop.id));
  
  if (upcomingBuses.length > 0) {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-400 border-t border-white/10 pt-1.5">
      <strong>Next Arrivals:</strong>
      <ul class="mt-1 space-y-1">`;
    
    upcomingBuses.slice(0, 3).forEach(b => {
      const r = routes[b.routeId];
      // Estimate minutes based on index distance
      const stopIdx = r.stops.indexOf(stop.id);
      let distIndex = stopIdx - b.positionIndex;
      if (distIndex < 0 && r.isCircular) {
        distIndex += r.stops.length;
      }
      
      let eta = 0;
      if (distIndex > 0) {
        eta = Math.round(distIndex * 4.5 + (1 - b.progress) * 4);
      } else if (distIndex === 0) {
        eta = Math.round((1 - b.progress) * 4);
      } else {
        eta = Math.round((r.stops.length - b.positionIndex + stopIdx) * 4.5);
      }
      
      if (eta < 1) eta = 'Arriving';
      else eta = `${eta} min`;

      upcomingHTML += `<li class="flex justify-between">
        <span class="text-slate-300 font-semibold">${r.shortName} (${b.id})</span>
        <span class="text-emerald-400">${eta}</span>
      </li>`;
    });
    upcomingHTML += `</ul></div>`;
  } else {
    upcomingHTML = `<div class="mt-2 text-[10px] text-slate-500 italic border-t border-white/10 pt-1">No upcoming buses scheduled.</div>`;
  }

  return `
    <div class="p-1 font-sans">
      <div class="font-bold text-white text-sm mb-1">${stop.name}</div>
      <div class="text-[10px] text-indigo-300 font-semibold uppercase tracking-wider mb-1.5">${stop.type} Station</div>
      <div class="flex gap-1.5">${linesHTML}</div>
      ${upcomingHTML}
    </div>
  `;
}

/* ==========================================
   4. SIMULATION TELEMETRY ENGINE
   ========================================== */
function startSimulation() {
  // Run loop every 2.5 seconds to advance buses
  setInterval(() => {
    buses.forEach(bus => {
      if (bus.status !== 'active') return;

      const route = routes[bus.routeId];
      
      // Speed fluctuations
      let speedVariance = (Math.random() - 0.5) * 5;
      bus.speed = Math.max(15, Math.min(65, Math.round(bus.speed + speedVariance)));
      
      // Occupancy changes slightly
      if (Math.random() > 0.7) {
        let change = Math.floor(Math.random() * 5) - 2;
        bus.occupancy = Math.max(2, Math.min(bus.capacity, bus.occupancy + change));
      }

      // Base step size
      let step = 0.05;
      // Delay factors
      if (transitState.weatherCondition === 'rain') step *= 0.8;
      if (transitState.weatherCondition === 'snow') step *= 0.6;
      if (transitState.trafficDelay > 0) step *= (1 / (1 + (transitState.trafficDelay / 10)));

      bus.progress += step;

      // Check segment transition
      if (bus.progress >= 1.0) {
        bus.progress = 0;
        
        // Go to next stop
        if (route.isCircular) {
          bus.positionIndex = (bus.positionIndex + 1) % route.stops.length;
        } else {
          bus.positionIndex += bus.direction;
          
          // Rebound if terminal reached
          if (bus.positionIndex >= route.stops.length - 1) {
            bus.positionIndex = route.stops.length - 1;
            bus.direction = -1;
          } else if (bus.positionIndex <= 0) {
            bus.positionIndex = 0;
            bus.direction = 1;
          }
        }
      }
    });

    // Update map overlays
    updateBusMarkers();
    
    // Live update inspectors and listings
    if (transitState.selectedBusId) {
      selectBus(transitState.selectedBusId);
    }
    
    updateSchedulesTable();
    updateDashboardMetrics();
  }, 2500);
}

/* ==========================================
   5. ROUTE OPTIMIZATION ENGINE (DIJKSTRA)
   ========================================== */
function optimizeRoute(startStopId, endStopId, criteria = 'fastest') {
  if (startStopId === endStopId) {
    return { status: 'error', message: 'Starting point and Destination cannot be the same.' };
  }

  const dist = {};
  const prev = {};
  const viaRoute = {}; // Track which route was used to reach node
  const queue = new Set();

  // Initialize
  Object.keys(stops).forEach(stopId => {
    dist[stopId] = Infinity;
    prev[stopId] = null;
    viaRoute[stopId] = null;
    queue.add(stopId);
  });

  dist[startStopId] = 0;

  while (queue.size > 0) {
    // Find node with minimum distance in queue
    let u = null;
    let minDist = Infinity;
    queue.forEach(node => {
      if (dist[node] < minDist) {
        minDist = dist[node];
        u = node;
      }
    });

    if (u === null || dist[u] === Infinity) break;
    if (u === endStopId) break; // Reached goal

    queue.delete(u);

    // Scan neighbors
    const neighbors = networkGraph[u] || {};
    Object.keys(neighbors).forEach(v => {
      if (!queue.has(v)) return; // Already processed

      const edges = neighbors[v];
      edges.forEach(edge => {
        // Calculate dynamic edge weight (travel time in minutes)
        let weight = getEdgeWeight(u, v, edge.routeId);
        
        // Apply transfer penalty
        let transferPenalty = 0;
        if (prev[u] && viaRoute[u] !== edge.routeId) {
          // If switching to another route, add a transfer penalty wait time (e.g. 5 minutes)
          transferPenalty = 5.0;
        }

        // Adjust for special criteria
        if (criteria === 'shortest') {
          // Minimize physical distance
          weight = edge.distance;
        } else if (criteria === 'transfers') {
          // Strongly weight transfers
          weight = 1 + (transferPenalty * 10);
        } else {
          // Fastest (default): time + transfer wait
          weight += transferPenalty;
        }

        const alt = dist[u] + weight;
        if (alt < dist[v]) {
          dist[v] = alt;
          prev[v] = u;
          viaRoute[v] = edge.routeId;
        }
      });
    });
  }

  // Reconstruct path
  if (dist[endStopId] === Infinity) {
    return { status: 'error', message: 'No route found between selected stops.' };
  }

  const path = [];
  let curr = endStopId;
  while (curr !== null) {
    path.unshift(curr);
    curr = prev[curr];
  }

  // Format steps/instructions
  const instructions = [];
  let totalDuration = 0;
  let totalDistance = 0;
  let transfers = 0;
  let currentSegment = null;

  for (let i = 0; i < path.length - 1; i++) {
    const u = path[i];
    const v = path[i+1];
    const routeId = viaRoute[v];
    const route = routes[routeId];

    const edges = networkGraph[u][v] || [];
    const edge = edges.find(e => e.routeId === routeId);
    
    // Add real-time dynamic weights
    const segmentTime = getEdgeWeight(u, v, routeId);

    totalDuration += segmentTime;
    totalDistance += edge.distance;

    // Detect transfer
    if (currentSegment && currentSegment.routeId !== routeId) {
      transfers++;
      instructions.push({
        type: 'transfer',
        fromRoute: currentSegment.routeId,
        toRoute: routeId,
        stopId: u,
        stopName: stops[u].name,
        time: 5.0 // Wait time
      });
      totalDuration += 5.0; // Add transfer overhead
    }

    if (!currentSegment || currentSegment.routeId !== routeId) {
      if (currentSegment) {
        // Close previous segment
        instructions.push(currentSegment);
      }
      currentSegment = {
        type: 'ride',
        routeId: routeId,
        routeName: route.name,
        routeColor: route.color,
        shortName: route.shortName,
        startStop: u,
        startStopName: stops[u].name,
        endStop: v,
        endStopName: stops[v].name,
        stopsCount: 1,
        duration: segmentTime,
        stopsTraversed: [stops[u].name, stops[v].name]
      };
    } else {
      currentSegment.endStop = v;
      currentSegment.endStopName = stops[v].name;
      currentSegment.stopsCount++;
      currentSegment.duration += segmentTime;
      currentSegment.stopsTraversed.push(stops[v].name);
    }
  }

  if (currentSegment) {
    instructions.push(currentSegment);
  }

  return {
    status: 'success',
    path: path,
    totalDuration: Math.round(totalDuration),
    totalDistance: parseFloat(totalDistance.toFixed(2)),
    transfers: transfers,
    instructions: instructions
  };
}

function handleRouteSearch() {
  const origin = document.getElementById('opt-origin').value;
  const destination = document.getElementById('opt-destination').value;
  const criteria = document.querySelector('input[name="opt-criteria"]:checked').value;

  const result = optimizeRoute(origin, destination, criteria);
  const resultsContainer = document.getElementById('optimization-results');
  
  // Clear previous overlays
  if (activeOptimizationOverlay) {
    map.removeLayer(activeOptimizationOverlay);
    activeOptimizationOverlay = null;
  }

  if (result.status === 'error') {
    resultsContainer.innerHTML = `
      <div class="p-4 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex gap-3">
        <i class="fas fa-exclamation-triangle mt-1"></i>
        <span>${result.message}</span>
      </div>
    `;
    return;
  }

  // Draw optimized path on map
  const pathCoords = result.path.map(stopId => [stops[stopId].lat, stops[stopId].lng]);
  activeOptimizationOverlay = L.polyline(pathCoords, {
    color: '#FFFFFF',
    weight: 6,
    opacity: 0.9,
    dashArray: '10, 10',
    className: 'optimized-path-overlay'
  }).addTo(map);

  // Zoom map to fit path bounds
  map.fitBounds(activeOptimizationOverlay.getBounds(), { padding: [50, 50] });

  // Render text instructions
  let html = `
    <div class="p-4 rounded-lg bg-indigo-950/30 border border-indigo-500/20 mb-4">
      <div class="flex items-center justify-between mb-3 border-b border-white/5 pb-2">
        <span class="text-slate-400 text-xs uppercase tracking-wider font-semibold">Optimized Path</span>
        <span class="text-[10px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded font-bold uppercase">${criteria}</span>
      </div>
      <div class="grid grid-cols-3 gap-3 text-center">
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDuration} <span class="text-xs text-slate-400">min</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Travel Time</div>
        </div>
        <div class="border-r border-white/5">
          <div class="text-xl font-bold text-white">${result.totalDistance} <span class="text-xs text-slate-400">km</span></div>
          <div class="text-[10px] text-slate-500 uppercase">Distance</div>
        </div>
        <div>
          <div class="text-xl font-bold text-white">${result.transfers}</div>
          <div class="text-[10px] text-slate-500 uppercase">Transfers</div>
        </div>
      </div>
    </div>
    
    <div class="space-y-4">
  `;

  result.instructions.forEach((step, idx) => {
    if (step.type === 'ride') {
      const r = routes[step.routeId];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: ${step.routeColor}; border-color: ${step.routeColor}"></div>
          <div class="flex items-center gap-2 mb-1">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold text-white" style="background-color: ${step.routeColor}">
              ${step.shortName}
            </span>
            <span class="text-xs font-semibold text-slate-200">Board at ${step.startStopName}</span>
          </div>
          <div class="text-sm text-white font-medium">${step.routeName}</div>
          <div class="text-[11px] text-slate-400 mt-1 flex items-center gap-3">
            <span><i class="far fa-clock mr-1"></i>~${Math.round(step.duration)} min</span>
            <span><i class="fas fa-list-ul mr-1"></i>${step.stopsCount} stops</span>
          </div>
          
          <div class="mt-2 bg-slate-900/40 border border-white/5 rounded p-2 text-[11px] text-slate-400 hidden" id="substops-${idx}">
            <strong class="text-slate-300 block mb-1">Stop List:</strong>
            ${step.stopsTraversed.join(' &rarr; ')}
          </div>
          <button onclick="document.getElementById('substops-${idx}').classList.toggle('hidden')" class="text-[10px] text-indigo-400 hover:text-indigo-300 mt-1 focus:outline-none">
            Toggle intermediate stops
          </button>
        </div>
      `;
    } else if (step.type === 'transfer') {
      const fromR = routes[step.fromRoute];
      const toR = routes[step.toRoute];
      html += `
        <div class="timeline-item">
          <div class="timeline-dot" style="background-color: #A78BFA"></div>
          <div class="flex items-center gap-2 text-xs font-semibold text-indigo-300 mb-1">
            <i class="fas fa-exchange-alt"></i>
            <span>Transfer Point: ${step.stopName}</span>
          </div>
          <div class="text-[11px] text-slate-400">
            De-board <span class="text-white font-medium">${fromR.shortName}</span> and transfer to 
            <span class="text-white font-medium">${toR.shortName}</span>
          </div>
          <div class="text-[10px] text-emerald-400 mt-1">
            <i class="far fa-clock mr-1"></i>Estimated transfer wait: ~${step.time} min
          </div>
        </div>
      `;
    }
  });

  // End destination
  const lastStop = stops[result.path[result.path.length - 1]];
  html += `
      <div class="timeline-item">
        <div class="timeline-dot" style="background-color: #10B981"></div>
        <div class="text-xs font-bold text-emerald-400">Arrive at Destination</div>
        <div class="text-sm font-semibold text-white">${lastStop.name}</div>
      </div>
    </div>
  `;

  resultsContainer.innerHTML = html;
}

/* ==========================================
   6. SCHEDULES & SCHEDULE TABLE GENERATION
   ========================================== */
function updateSchedulesTable() {
  const tbody = document.getElementById('schedules-tbody');
  if (!tbody) return;

  tbody.innerHTML = '';
  const searchVal = document.getElementById('sched-search').value.toLowerCase();

  Object.keys(routes).forEach(routeId => {
    const route = routes[routeId];
    if (searchVal && !route.name.toLowerCase().includes(searchVal) && !route.shortName.toLowerCase().includes(searchVal)) {
      return;
    }

    const routeBuses = buses.filter(b => b.routeId === routeId);
    const activeCount = routeBuses.filter(b => b.status === 'active').length;
    const isOffline = activeCount === 0;

    let statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Operational</span>`;
    if (isOffline) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">Out of Service</span>`;
    } else if (transitState.trafficDelay > 5) {
      statusPill = `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Minor Delays</span>`;
    }

    // Determine upcoming countdown for main station (Central)
    let countdownStr = 'N/A';
    if (!isOffline) {
      const centralIdx = route.stops.indexOf('central');
      if (centralIdx !== -1) {
        // Find nearest bus heading to central
        let minEta = Infinity;
        routeBuses.forEach(b => {
          if (b.status !== 'active') return;

          let diff = centralIdx - b.positionIndex;
          if (diff < 0 && route.isCircular) diff += route.stops.length;
          
          let eta = 0;
          if (diff > 0) {
            eta = Math.round(diff * 4.5 + (1 - b.progress) * 4);
          } else if (diff === 0) {
            eta = Math.round((1 - b.progress) * 4);
          } else {
            eta = Math.round((route.stops.length - b.positionIndex + centralIdx) * 4.5);
          }
          if (eta < minEta) minEta = eta;
        });
        
        countdownStr = minEta <= 1 ? 'Arriving' : `${minEta} min`;
      }
    }

    const row = document.createElement('tr');
    row.className = 'border-b border-white/5 hover:bg-white/[0.02] transition-colors';
    row.innerHTML = `
      <td class="px-4 py-3.5 flex items-center gap-3">
        <span class="px-2 py-1 rounded text-xs font-bold text-white shadow-md" style="background-color: ${route.color}">
          ${route.shortName}
        </span>
        <div class="text-sm font-semibold text-white">${route.name}</div>
      </td>
      <td class="px-4 py-3.5 text-slate-300 text-sm">
        ${stops[route.stops[0]].name} &rarr; ${stops[route.stops[route.stops.length - 1]].name}
      </td>
      <td class="px-4 py-3.5 text-center text-sm font-semibold text-white">
        ${countdownStr === 'Arriving' ? '<span class="text-emerald-400 animate-pulse font-bold">Arriving</span>' : countdownStr}
      </td>
      <td class="px-4 py-3.5 text-center text-slate-300 text-sm">
        ${activeCount}
      </td>
      <td class="px-4 py-3.5 text-right">
        ${statusPill}
      </td>
    `;
    tbody.appendChild(row);
  });
}

/* ==========================================
   7. DASHBOARD METRICS CALCULATION
   ========================================== */
function updateDashboardMetrics() {
  const activeBuses = buses.filter(b => b.status === 'active');
  const brokenBuses = buses.filter(b => b.status === 'broken');

  // 1. Fleet count
  document.getElementById('dash-active-count').innerText = activeBuses.length;
  document.getElementById('dash-total-count').innerText = buses.length;

  // 2. Average ETA
  // Compute average of next arrival times for all stops served by active buses
  let etas = [];
  buses.forEach(b => {
    if (b.status !== 'active') return;
    let baseEta = Math.round((1 - b.progress) * 4);
    etas.push(baseEta + transitState.trafficDelay);
  });
  const avgEta = etas.length > 0 ? Math.round(etas.reduce((a, b) => a + b, 0) / etas.length) : 0;
  document.getElementById('dash-avg-eta').innerText = `${avgEta} min`;

  // 3. System Load (Average Occupancy)
  let totalOccupancy = activeBuses.reduce((sum, b) => sum + b.occupancy, 0);
  let totalCapacity = activeBuses.reduce((sum, b) => sum + b.capacity, 0);
  const sysLoad = totalCapacity > 0 ? Math.round((totalOccupancy / totalCapacity) * 100) : 0;
  document.getElementById('dash-sys-load').innerText = `${sysLoad}%`;

  // 4. Active Alerts
  document.getElementById('dash-alert-count').innerText = transitState.activeAlerts.length;

  // Populate Alert Marquee bar
  const alertMarqueeContent = document.getElementById('alert-marquee-text');
  if (alertMarqueeContent) {
    if (transitState.activeAlerts.length > 0) {
      alertMarqueeContent.innerHTML = transitState.activeAlerts.map(a => `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-exclamation-triangle text-amber-400"></i>
          <span>${a.text}</span>
        </span>
      `).join('');
    } else {
      alertMarqueeContent.innerHTML = `
        <span class="mr-16 flex items-center gap-2 text-sm">
          <i class="fas fa-check-circle text-emerald-400"></i>
          <span>All lines running on time. Weather: ${transitState.weatherCondition.toUpperCase()}. No service alerts.</span>
        </span>
      `;
    }
  }

  // Build Recent Alerts list in dashboard
  const alertsList = document.getElementById('dash-alerts-list');
  if (alertsList) {
    alertsList.innerHTML = '';
    if (transitState.activeAlerts.length === 0) {
      alertsList.innerHTML = `
        <div class="text-sm text-slate-500 italic p-4 text-center">
          No service disruptions or warnings reported.
        </div>
      `;
    } else {
      transitState.activeAlerts.forEach(alert => {
        const item = document.createElement('div');
        item.className = 'p-3 rounded bg-slate-900/60 border-l-4 border-amber-500 flex gap-3 text-sm';
        item.innerHTML = `
          <i class="fas fa-exclamation-circle text-amber-500 mt-0.5"></i>
          <div>
            <div class="font-semibold text-white">${alert.text}</div>
            <div class="text-[10px] text-slate-500 mt-0.5">Reported: Just Now</div>
          </div>
        `;
        alertsList.appendChild(item);
      });
    }
  }

  // Populate Fleet Health in Dashboard
  const fleetGrid = document.getElementById('dash-fleet-grid');
  if (fleetGrid) {
    fleetGrid.innerHTML = '';
    buses.forEach(b => {
      const route = routes[b.routeId];
      const isBroken = b.status === 'broken';
      const capPct = Math.round((b.occupancy / b.capacity) * 100);
      
      let statusColor = 'bg-emerald-500 shadow-[0_0_8px_#10B981]';
      if (isBroken) statusColor = 'bg-rose-500 shadow-[0_0_8px_#EF4444]';
      else if (capPct > 80) statusColor = 'bg-yellow-500 shadow-[0_0_8px_#F59E0B]';

      const card = document.createElement('div');
      card.className = 'glass-panel p-3.5 rounded-lg flex flex-col gap-3 border border-white/5 transition-all duration-300 hover:border-white/10 hover:shadow-lg';
      card.innerHTML = `
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-2.5 h-2.5 rounded-full ${statusColor}"></div>
            <div>
              <div class="text-sm font-bold text-white flex items-center gap-2">
                <span>${b.id}</span>
                <span class="px-1.5 py-0.2 bg-white/10 text-white rounded text-[8px] font-semibold">${route.shortName}</span>
              </div>
              <div class="text-[10px] text-slate-400 uppercase font-medium mt-0.5">${b.driver}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs font-semibold text-white">${capPct}% Occupied</div>
            <div class="text-[10px] text-slate-400 mt-0.5">${b.speed} km/h</div>
          </div>
        </div>
        <div class="space-y-1">
          <div class="progress-bar-bg w-full">
            <div class="progress-bar-fill" style="width: ${capPct}%; background-color: ${isBroken ? '#EF4444' : route.color}; box-shadow: 0 0 6px ${isBroken ? '#EF4444' : route.color}80;"></div>
          </div>
        </div>
      `;
      fleetGrid.appendChild(card);
    });
  }

  // 5. Update Load Chart
  updateDashboardChart(sysLoad);
}

function updateDashboardChart(currentLoad) {
  const chartEl = document.getElementById('dashboard-load-chart');
  if (!chartEl) return;

  // Append new load, remove oldest
  transitState.systemLoadHistory.push(currentLoad);
  if (transitState.systemLoadHistory.length > 12) {
    transitState.systemLoadHistory.shift();
  }

  chartEl.innerHTML = '';
  
  transitState.systemLoadHistory.forEach((val, idx) => {
    // Generate label: e.g. "Now", or "-10m", "-20m", etc.
    const diffMin = (12 - 1 - idx) * 10;
    const label = diffMin === 0 ? 'Now' : `-${diffMin}m`;

    const barContainer = document.createElement('div');
    barContainer.className = 'chart-bar-container';
    
    // Choose color gradient based on value
    let fromColor = 'rgba(99, 102, 241, 0.15)';
    let toColor = '#6366F1'; // Accent indigo
    if (val > 80) {
      fromColor = 'rgba(239, 68, 68, 0.15)';
      toColor = '#EF4444'; // Red
    } else if (val > 55) {
      fromColor = 'rgba(245, 158, 11, 0.15)';
      toColor = '#F59E0B'; // Amber
    }

    barContainer.innerHTML = `
      <div class="chart-tooltip">
        <span class="font-bold text-white">${val}% Load</span>
        <span class="text-slate-400 block">${label}</span>
      </div>
      <div class="chart-bar" style="height: ${Math.max(10, val)}%; background: linear-gradient(to top, ${fromColor} 0%, ${toColor} 100%); box-shadow: 0 0 10px ${toColor}25;"></div>
    `;
    chartEl.appendChild(barContainer);
  });
}

/* ==========================================
   8. ADMIN INTERFACES & INPUT EVENT LISTENERS
   ========================================== */
function setupEventListeners() {
  // Optimization Search Trigger
  const optSubmit = document.getElementById('opt-find-route');
  if (optSubmit) {
    optSubmit.addEventListener('click', handleRouteSearch);
  }

  // Schedules Search Trigger
  const schedSearch = document.getElementById('sched-search');
  if (schedSearch) {
    schedSearch.addEventListener('input', updateSchedulesTable);
  }

  // Admin Controls
  // 1. Weather dropdown
  const weatherSelect = document.getElementById('admin-weather');
  if (weatherSelect) {
    weatherSelect.addEventListener('change', (e) => {
      transitState.weatherCondition = e.target.value;
      addNotification(`Weather changed to ${e.target.value.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 2. Traffic slider
  const trafficSlider = document.getElementById('admin-traffic');
  const trafficVal = document.getElementById('admin-traffic-value');
  if (trafficSlider && trafficVal) {
    trafficSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value);
      transitState.trafficDelay = val;
      trafficVal.innerText = `${val}m`;
      buildNetworkGraph(); // Re-weight edges
      updateDashboardMetrics();
    });
  }

  // 3. Inject breakdown
  const busDropdown = document.getElementById('admin-bus-dropdown');
  const breakdownBtn = document.getElementById('admin-trigger-breakdown');
  if (busDropdown && breakdownBtn) {
    // Populate dropdown with active buses
    const updateDropdown = () => {
      busDropdown.innerHTML = '';
      buses.forEach(b => {
        const option = document.createElement('option');
        option.value = b.id;
        option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
        busDropdown.appendChild(option);
      });
    };
    
    updateDropdown();

    breakdownBtn.addEventListener('click', () => {
      const selectedBusId = busDropdown.value;
      const bus = buses.find(b => b.id === selectedBusId);
      if (!bus) return;

      if (bus.status === 'active') {
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        // Add to active alerts
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        bus.status = 'active';
        bus.speed = 30;
        bus.occupancy = Math.floor(Math.random() * 20) + 10;
        addNotification(`RESOLVED: Bus ${bus.id} resolved failure and rejoined network.`, 'success');
        // Remove from alerts
        transitState.activeAlerts = transitState.activeAlerts.filter(
          a => !a.text.includes(`${routes[bus.routeId].shortName} line due to vehicle breakdown`)
        );
      }
      
      updateDropdown();
      buildNetworkGraph(); // Recompile edges
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Inject alert
  const alertInput = document.getElementById('admin-alert-text');
  const alertBtn = document.getElementById('admin-submit-alert');
  const clearAlertsBtn = document.getElementById('admin-clear-alerts');
  if (alertInput && alertBtn && clearAlertsBtn) {
    alertBtn.addEventListener('click', () => {
      const text = alertInput.value.trim();
      if (!text) return;

      transitState.activeAlerts.push({
        id: Date.now(),
        type: 'warning',
        text: text
      });
      alertInput.value = '';
      addNotification(`New alert broadcated to system billboard.`);
      updateDashboardMetrics();
    });

    clearAlertsBtn.addEventListener('click', () => {
      transitState.activeAlerts = [];
      addNotification(`Cleared all active service announcements.`);
      updateDashboardMetrics();
    });
  }

  // Quick Dispatch Actions
  // 1. Weather toggle
  const btnQuickWeather = document.getElementById('quick-action-weather');
  if (btnQuickWeather) {
    btnQuickWeather.addEventListener('click', () => {
      const conditions = ['clear', 'rain', 'snow'];
      const nextIndex = (conditions.indexOf(transitState.weatherCondition) + 1) % conditions.length;
      const nextCondition = conditions[nextIndex];
      transitState.weatherCondition = nextCondition;

      // Sync with Admin Console dropdown
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = nextCondition;

      addNotification(`Weather changed to ${nextCondition.toUpperCase()}. Grid speeds adjusted.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 2. Traffic toggle
  const btnQuickTraffic = document.getElementById('quick-action-traffic');
  if (btnQuickTraffic) {
    btnQuickTraffic.addEventListener('click', () => {
      const delays = [0, 5, 10, 15];
      const nextIndex = (delays.indexOf(transitState.trafficDelay) + 1) % delays.length;
      const nextDelay = delays[nextIndex];
      transitState.trafficDelay = nextDelay;

      // Sync with Admin Console controls
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = nextDelay;
      if (trafficVal) trafficVal.innerText = `${nextDelay}m`;

      addNotification(`Traffic delay margin set to +${nextDelay} min between stops.`);
      buildNetworkGraph();
      updateDashboardMetrics();
    });
  }

  // 3. Disruption toggle (mechanical breakdown)
  const btnQuickDisruption = document.getElementById('quick-action-disruption');
  if (btnQuickDisruption) {
    btnQuickDisruption.addEventListener('click', () => {
      const activeBuses = buses.filter(b => b.status === 'active');
      if (activeBuses.length > 0) {
        const bus = activeBuses[Math.floor(Math.random() * activeBuses.length)];
        bus.status = 'broken';
        bus.speed = 0;
        bus.occupancy = 0;
        addNotification(`CRITICAL: Bus ${bus.id} reports mechanical failure. Out of service.`, 'danger');
        transitState.activeAlerts.push({
          id: Date.now(),
          type: 'danger',
          text: `Service Delays on ${routes[bus.routeId].shortName} line due to vehicle breakdown.`
        });
      } else {
        const brokenBus = buses.find(b => b.status === 'broken');
        if (brokenBus) {
          brokenBus.status = 'active';
          brokenBus.speed = 30;
          brokenBus.occupancy = Math.floor(Math.random() * 20) + 10;
          addNotification(`RESOLVED: Bus ${brokenBus.id} resolved failure and rejoined network.`, 'success');
          transitState.activeAlerts = transitState.activeAlerts.filter(
            a => !a.text.includes(`${routes[brokenBus.routeId].shortName} line due to vehicle breakdown`)
          );
        }
      }

      // Sync Admin dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }

  // 4. Reset Network systems
  const btnQuickReset = document.getElementById('quick-action-reset');
  if (btnQuickReset) {
    btnQuickReset.addEventListener('click', () => {
      // Reset weather
      transitState.weatherCondition = 'clear';
      const weatherSelect = document.getElementById('admin-weather');
      if (weatherSelect) weatherSelect.value = 'clear';

      // Reset traffic
      transitState.trafficDelay = 0;
      const trafficSlider = document.getElementById('admin-traffic');
      const trafficVal = document.getElementById('admin-traffic-value');
      if (trafficSlider) trafficSlider.value = 0;
      if (trafficVal) trafficVal.innerText = '0m';

      // Repair all broken buses
      buses.forEach(bus => {
        if (bus.status === 'broken') {
          bus.status = 'active';
          bus.speed = 30;
          bus.occupancy = Math.floor(Math.random() * 20) + 10;
        }
      });

      // Clear alerts
      transitState.activeAlerts = [];

      // Sync dropdown
      const busDropdown = document.getElementById('admin-bus-dropdown');
      if (busDropdown) {
        busDropdown.innerHTML = '';
        buses.forEach(b => {
          const option = document.createElement('option');
          option.value = b.id;
          option.innerText = `${b.id} (${routes[b.routeId].shortName} - ${b.status.toUpperCase()})`;
          busDropdown.appendChild(option);
        });
      }

      addNotification(`Network reset. Weather: CLEAR, Delays: NONE, Fleet status: OPERATIONAL.`, 'success');
      buildNetworkGraph();
      updateBusMarkers();
      updateDashboardMetrics();
    });
  }
}

// Side notification drawer helper
function addNotification(message, type = 'info') {
  const container = document.getElementById('notification-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'glass-panel p-3.5 rounded-lg border flex gap-3 text-sm animate-fade-in shadow-lg w-72 mb-3 transform translate-x-12 opacity-0 transition-all duration-300';
  
  let icon = '<i class="fas fa-info-circle text-indigo-400"></i>';
  let border = 'border-indigo-500/30';
  if (type === 'danger') {
    icon = '<i class="fas fa-times-circle text-rose-500"></i>';
    border = 'border-rose-500/30';
  } else if (type === 'success') {
    icon = '<i class="fas fa-check-circle text-emerald-400"></i>';
    border = 'border-emerald-500/30';
  }

  toast.classList.add(border);
  toast.innerHTML = `
    <div class="mt-0.5">${icon}</div>
    <div class="flex-1">
      <div class="font-semibold text-white">System Advisory</div>
      <div class="text-slate-300 text-xs mt-0.5">${message}</div>
    </div>
  `;

  container.appendChild(toast);
  
  // Animate in
  setTimeout(() => {
    toast.classList.remove('translate-x-12', 'opacity-0');
  }, 50);

  // Remove after 4 seconds
  setTimeout(() => {
    toast.classList.add('translate-x-12', 'opacity-0');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4500);
}
