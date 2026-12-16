(() => {
  const STATUS_META = {
    singing: { label: 'Caroling Here Now', className: 'status-singing' },
    moving: { label: 'Heading to Next Home', className: 'status-moving' },
    break: { label: 'Short Break / Refreshments', className: 'status-break' },
    standby: { label: 'Starting Soon', className: 'status-standby' },
    finished: { label: 'Carols Finished Tonight', className: 'status-finished' }
  };

  const PIN_STORAGE_KEY = 'carol_coordinator_pin';

  let appState = null;
  let coordinatorPin = sessionStorage.getItem(PIN_STORAGE_KEY) || '';
  let selectedStatus = 'singing';
  let activeStopIdForForm = null;
  let mapInstance = null;
  let mapMarker = null;
  let eventSource = null;
  let lastRenderedHouseKey = '';
  let lastVisitedCount = 0;

  const $ = (id) => document.getElementById(id);

  function showToast(message) {
    const toast = $('toast');
    $('toastText').textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 2600);
  }

  function formatTimeAgo(isoString) {
    if (!isoString) return 'Updated recently';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
    if (diffSec < 15) return 'Updated just now';
    if (diffSec < 60) return `Updated ${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Updated ${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
    const diffHr = Math.floor(diffMin / 60);
    return `Updated ${diffHr} hr${diffHr === 1 ? '' : 's'} ago`;
  }

  function updateFreshnessVisual(isoString) {
    $('updatedAgo').textContent = formatTimeAgo(isoString);
    const arc = $('freshnessArc');
    if (!arc || !isoString) return;
    const circumference = 56.55;
    const elapsedSec = Math.max(0, (Date.now() - new Date(isoString).getTime()) / 1000);
    // Full ring when fresh (< 30s), gradually drains over 30 mins
    const ratio = Math.max(0.14, 1 - Math.min(elapsedSec, 1800) / 1800);
    arc.style.strokeDashoffset = String(circumference * (1 - ratio));
  }

  function formatClockTime(isoString) {
    if (!isoString) return '';
    try {
      return new Date(isoString).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function buildGoogleMapsUrl(loc) {
    if (!loc) return '';
    if (loc.mapsUrl) return loc.mapsUrl;
    if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
      return `https://www.google.com/maps/dir/?api=1&destination=${loc.lat},${loc.lng}`;
    }
    if (loc.address) {
      return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(loc.address)}`;
    }
    return '';
  }

  function buildAppleMapsUrl(loc) {
    if (!loc) return '';
    if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
      return `https://maps.apple.com/?daddr=${loc.lat},${loc.lng}`;
    }
    if (loc.address) {
      return `https://maps.apple.com/?daddr=${encodeURIComponent(loc.address)}`;
    }
    return '';
  }

  function animateCounter(el, from, to) {
    if (from === to) {
      el.textContent = String(to);
      return;
    }
    const start = performance.now();
    const duration = 500;
    function tick(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(from + (to - from) * eased));
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function animateCoordsScramble(el, targetText) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = targetText;
      return;
    }
    const digits = '0123456789';
    let frame = 0;
    const totalFrames = 14;
    clearInterval(el._scrambleTimer);
    el._scrambleTimer = setInterval(() => {
      frame += 1;
      if (frame >= totalFrames) {
        clearInterval(el._scrambleTimer);
        el.textContent = targetText;
        return;
      }
      const revealRatio = frame / totalFrames;
      el.textContent = targetText
        .split('')
        .map((ch, idx) => {
          if (idx / targetText.length < revealRatio || !/\d/.test(ch)) return ch;
          return digits[Math.floor(Math.random() * digits.length)];
        })
        .join('');
    }, 28);
  }

  function setConnectionStatus(isLive) {
    const pill = $('connectionPill');
    const text = $('connectionText');
    if (isLive) {
      pill.classList.add('conn-live');
      text.textContent = 'Live Stream';
    } else {
      pill.classList.remove('conn-live');
      text.textContent = 'Reconnecting';
    }
  }

  function renderMap(current) {
    const hasCoords = typeof current.lat === 'number' && typeof current.lng === 'number';
    const mapBox = $('liveMap');
    const fallback = $('mapFallback');
    const gpsBadge = $('gpsIndicator');
    const coordsLabel = $('coordsLabel');

    if (!hasCoords || typeof window.L === 'undefined') {
      mapBox.classList.add('hidden');
      fallback.classList.remove('hidden');
      gpsBadge.classList.add('hidden');

      if (current.mapsUrl || current.address) {
        coordsLabel.textContent = 'Direct navigation ready';
        $('mapFallbackTitle').textContent = 'Open in Maps to navigate';
        $('mapFallbackDesc').textContent =
          'A direct Google Maps link or address is active. Tap "Navigate in Google Maps" above for turn-by-turn directions.';
      } else {
        coordsLabel.textContent = 'Waiting for GPS pin';
        $('mapFallbackTitle').textContent = 'Awaiting live pin';
        $('mapFallbackDesc').textContent =
          'Once the coordinator locks GPS or pastes a Maps link, the animated beacon appears here automatically.';
      }
      return;
    }

    fallback.classList.add('hidden');
    mapBox.classList.remove('hidden');
    gpsBadge.classList.remove('hidden');
    animateCoordsScramble(coordsLabel, `${current.lat.toFixed(5)}, ${current.lng.toFixed(5)}`);

    const latLng = [current.lat, current.lng];

    if (!mapInstance) {
      mapInstance = window.L.map(mapBox, {
        zoomControl: true,
        attributionControl: false
      }).setView(latLng, 17);

      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(mapInstance);

      const beaconIcon = window.L.divIcon({
        className: '',
        html:
          '<div class="carol-beacon-wrap">' +
          '<span class="carol-beacon-ring"></span>' +
          '<span class="carol-beacon-ring ring-2"></span>' +
          '<span class="carol-beacon-core"></span>' +
          '</div>',
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });

      mapMarker = window.L.marker(latLng, { icon: beaconIcon }).addTo(mapInstance);
    } else {
      mapInstance.flyTo(latLng, 17, { duration: 1.0 });
      mapMarker.setLatLng(latLng);
    }

    mapMarker.bindPopup(current.houseName || 'Carol House');
    setTimeout(() => {
      if (mapInstance) mapInstance.invalidateSize();
    }, 90);
  }

  function renderTimeline(state) {
    const container = $('routeList');
    const counter = $('stopCounter');
    const title = $('timelineTitle');
    const sub = $('timelineSub');
    container.innerHTML = '';

    const stops = state.stops || [];
    const history = state.history || [];

    if (stops.length > 0) {
      title.textContent = "Tonight's Carol Route";
      const visitedCount = stops.filter((s) => s.visited).length;
      sub.textContent = `${visitedCount} of ${stops.length} homes visited`;
      counter.textContent = `${stops.length} stop${stops.length === 1 ? '' : 's'}`;

      stops.forEach((stop, idx) => {
        const isActive = state.current && state.current.activeStopId === stop.id;
        const item = document.createElement('div');
        item.className = `stop-item${isActive ? ' is-active' : ''}${stop.visited && !isActive ? ' is-visited' : ''}`;
        item.style.setProperty('--idx', String(idx));

        const marker = document.createElement('div');
        marker.className = 'stop-marker';
        marker.textContent = stop.visited && !isActive ? '✓' : String(idx + 1);

        const info = document.createElement('div');
        info.className = 'stop-info';

        const titleRow = document.createElement('div');
        titleRow.className = 'stop-title-row';

        const nameEl = document.createElement('p');
        nameEl.className = 'stop-name';
        nameEl.textContent = stop.houseName;
        titleRow.appendChild(nameEl);

        if (isActive) {
          const badge = document.createElement('span');
          badge.className = 'stop-badge';
          badge.textContent = 'Now Here';
          titleRow.appendChild(badge);
        } else if (stop.visited) {
          const badge = document.createElement('span');
          badge.className = 'stop-badge';
          badge.style.color = '#87ffd0';
          badge.textContent = 'Visited';
          titleRow.appendChild(badge);
        }

        info.appendChild(titleRow);

        if (stop.address) {
          const addrEl = document.createElement('p');
          addrEl.className = 'stop-addr';
          addrEl.textContent = stop.address;
          info.appendChild(addrEl);
        }

        item.appendChild(marker);
        item.appendChild(info);
        container.appendChild(item);
      });
      return;
    }

    title.textContent = 'Homes Visited Tonight';
    sub.textContent = 'Live log of recent stops';
    counter.textContent = `${history.length} stop${history.length === 1 ? '' : 's'}`;

    if (history.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-copy';
      empty.textContent =
        'No homes logged yet tonight. As the coordinator updates each house, the stop history will appear here.';
      container.appendChild(empty);
      return;
    }

    history.forEach((entry, idx) => {
      const item = document.createElement('div');
      item.className = `stop-item${idx === 0 ? ' is-active' : ' is-visited'}`;
      item.style.setProperty('--idx', String(idx));

      const marker = document.createElement('div');
      marker.className = 'stop-marker';
      marker.textContent = idx === 0 ? '★' : '✓';

      const info = document.createElement('div');
      info.className = 'stop-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'stop-title-row';

      const nameEl = document.createElement('p');
      nameEl.className = 'stop-name';
      nameEl.textContent = entry.houseName;
      titleRow.appendChild(nameEl);

      const timeEl = document.createElement('span');
      timeEl.className = 'stop-badge';
      timeEl.textContent = idx === 0 ? 'Current' : formatClockTime(entry.updatedAt);
      titleRow.appendChild(timeEl);

      info.appendChild(titleRow);
      if (entry.address) {
        const addrEl = document.createElement('p');
        addrEl.className = 'stop-addr';
        addrEl.textContent = entry.address;
        info.appendChild(addrEl);
      }

      item.appendChild(marker);
      item.appendChild(info);
      container.appendChild(item);
    });
  }

  function renderTelemetry(state) {
    const current = state.current || {};
    const stops = state.stops || [];
    const history = state.history || [];

    const visitedCount = stops.length > 0 ? stops.filter((s) => s.visited).length : history.length;
    animateCounter($('visitedStat'), lastVisitedCount, visitedCount);
    lastVisitedCount = visitedCount;

    const gpsStat = $('gpsStat');
    if (typeof current.lat === 'number' && typeof current.lng === 'number') {
      gpsStat.textContent = 'Locked';
    } else if (current.mapsUrl || current.address) {
      gpsStat.textContent = 'Link Ready';
    } else {
      gpsStat.textContent = 'Standby';
    }

    const activeId = current.activeStopId;
    const nextStop = stops.find((s) => !s.visited && s.id !== activeId);
    $('upNextStat').textContent = nextStop
      ? nextStop.houseName
      : stops.length > 0 && visitedCount >= stops.length
        ? 'Final Stop'
        : 'Live Ad-hoc';
  }

  function renderCoordinatorManageStops(state) {
    const list = $('manageStopsList');
    const nextBanner = $('nextStopBanner');
    list.innerHTML = '';

    const stops = state.stops || [];
    const activeId = state.current ? state.current.activeStopId : null;
    const nextStop = stops.find((s) => !s.visited && s.id !== activeId);

    if (nextStop) {
      nextBanner.classList.remove('hidden');
      $('nextStopName').textContent = nextStop.houseName;
      $('jumpNextStopBtn').dataset.stopId = nextStop.id;
    } else {
      nextBanner.classList.add('hidden');
    }

    if (stops.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-copy';
      empty.textContent = 'No planned homes added yet. Add stops above to enable 1-tap switching.';
      list.appendChild(empty);
      return;
    }

    stops.forEach((stop, idx) => {
      const isActive = activeId === stop.id;
      const card = document.createElement('div');
      card.className = `manage-stop-card${isActive ? ' is-active' : ''}`;

      const top = document.createElement('div');
      top.className = 'manage-stop-top';

      const textWrap = document.createElement('div');
      const title = document.createElement('p');
      title.className = 'stop-name';
      title.textContent = `${idx + 1}. ${stop.houseName}`;
      textWrap.appendChild(title);

      if (stop.address) {
        const addr = document.createElement('p');
        addr.className = 'stop-addr';
        addr.textContent = stop.address;
        textWrap.appendChild(addr);
      }

      const stateTag = document.createElement('span');
      stateTag.className = 'tag';
      stateTag.textContent = isActive ? 'Active' : stop.visited ? 'Visited' : 'Upcoming';

      top.appendChild(textWrap);
      top.appendChild(stateTag);

      const actions = document.createElement('div');
      actions.className = 'manage-stop-actions';

      const goHereBtn = document.createElement('button');
      goHereBtn.type = 'button';
      goHereBtn.className = 'btn btn-primary btn-sm';
      goHereBtn.textContent = 'Caroling Here';
      goHereBtn.addEventListener('click', () => activatePlannedStop(stop.id, 'singing'));

      const movingBtn = document.createElement('button');
      movingBtn.type = 'button';
      movingBtn.className = 'btn btn-glass btn-sm';
      movingBtn.textContent = 'On the Way';
      movingBtn.addEventListener('click', () => activatePlannedStop(stop.id, 'moving'));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Remove';
      delBtn.addEventListener('click', () => deletePlannedStop(stop.id));

      actions.appendChild(goHereBtn);
      actions.appendChild(movingBtn);
      actions.appendChild(delBtn);

      card.appendChild(top);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function renderState(state) {
    appState = state;
    const current = state.current || {};
    const statusKey = STATUS_META[current.status] ? current.status : 'standby';
    const statusInfo = STATUS_META[statusKey];

    // Sync body atmosphere with live status
    document.body.setAttribute('data-status', statusKey);

    const houseKey = `${current.houseName}|${current.status}|${current.address}|${current.note}`;
    if (lastRenderedHouseKey && lastRenderedHouseKey !== houseKey) {
      const hero = $('heroCard');
      hero.classList.remove('is-morphing');
      void hero.offsetWidth;
      hero.classList.add('is-morphing');
    }
    lastRenderedHouseKey = houseKey;

    $('churchName').textContent = state.churchName || 'Church Home Carols';
    $('groupName').textContent = state.groupName || 'Live Carol Tracker';

    const badge = $('statusBadge');
    badge.className = `status-badge ${statusInfo.className}`;
    $('statusLabel').textContent = statusInfo.label;

    $('carolEqualizer').classList.toggle('hidden', statusKey !== 'singing');
    updateFreshnessVisual(current.updatedAt);

    $('currentHouseName').textContent = current.houseName || 'Starting Soon';

    const addrEl = $('currentAddress');
    if (current.address) {
      addrEl.textContent = current.address;
      addrEl.classList.remove('hidden');
    } else {
      addrEl.textContent = '';
      addrEl.classList.add('hidden');
    }

    const noteBox = $('noteBox');
    if (current.note) {
      $('currentNote').textContent = current.note;
      noteBox.classList.remove('hidden');
    } else {
      $('currentNote').textContent = '';
      noteBox.classList.add('hidden');
    }

    const updatedByLine = $('updatedByLine');
    if (current.updatedBy) {
      updatedByLine.textContent = `Updated by ${current.updatedBy} • ${formatClockTime(current.updatedAt)}`;
      updatedByLine.classList.remove('hidden');
    } else {
      updatedByLine.classList.add('hidden');
    }

    const gmapsUrl = buildGoogleMapsUrl(current);
    const gmapsBtn = $('googleMapsBtn');
    if (gmapsUrl) {
      gmapsBtn.href = gmapsUrl;
      gmapsBtn.classList.remove('disabled');
    } else {
      gmapsBtn.href = '#';
      gmapsBtn.classList.add('disabled');
    }

    const amapsUrl = buildAppleMapsUrl(current);
    const amapsBtn = $('appleMapsBtn');
    if (amapsUrl) {
      amapsBtn.href = amapsUrl;
      amapsBtn.classList.remove('disabled');
    } else {
      amapsBtn.href = '#';
      amapsBtn.classList.add('disabled');
    }

    renderTelemetry(state);
    renderMap(current);
    renderTimeline(state);
    renderCoordinatorManageStops(state);

    $('churchNameInput').value = state.churchName || '';
    $('groupNameInput').value = state.groupName || '';
  }

  function syncFormFromCurrent() {
    if (!appState || !appState.current) return;
    const c = appState.current;
    selectedStatus = c.status && c.status !== 'standby' ? c.status : 'singing';
    updateStatusChipsUI();
    $('houseNameInput').value = c.status === 'standby' ? '' : c.houseName || '';
    $('addressInput').value = c.address || '';
    $('mapsUrlInput').value = c.mapsUrl || '';
    $('latInput').value = typeof c.lat === 'number' ? c.lat : '';
    $('lngInput').value = typeof c.lng === 'number' ? c.lng : '';
    $('noteInput').value = c.status === 'standby' ? '' : c.note || '';
    $('updatedByInput').value = c.updatedBy || '';
    activeStopIdForForm = c.activeStopId || null;
  }

  function updateStatusChipsUI() {
    document.querySelectorAll('#statusChips .chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.status === selectedStatus);
    });
  }

  async function apiRequest(url, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (coordinatorPin) {
      headers['x-coordinator-pin'] = coordinatorPin;
    }

    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        coordinatorPin = '';
        sessionStorage.removeItem(PIN_STORAGE_KEY);
        showPinGate();
      }
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  async function fetchLatestState(showFeedback = false) {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to fetch state');
      const data = await res.json();
      renderState(data);
      if (showFeedback) showToast('Live location synced');
    } catch {
      if (showFeedback) showToast('Could not sync right now');
    }
  }

  function connectLiveStream() {
    if (eventSource) {
      eventSource.close();
    }
    eventSource = new EventSource('/api/stream');
    eventSource.addEventListener('state', (evt) => {
      setConnectionStatus(true);
      try {
        const nextState = JSON.parse(evt.data);
        renderState(nextState);
      } catch {
        // Ignore malformed frame
      }
    });
    eventSource.onopen = () => setConnectionStatus(true);
    eventSource.onerror = () => setConnectionStatus(false);
  }

  function showPinGate() {
    $('pinGate').classList.remove('hidden');
    $('coordinatorBody').classList.add('hidden');
    $('pinError').classList.add('hidden');
    $('pinInput').value = '';
  }

  function showCoordinatorWorkspace() {
    $('pinGate').classList.add('hidden');
    $('coordinatorBody').classList.remove('hidden');
    syncFormFromCurrent();
  }

  function openDrawer() {
    $('coordinatorOverlay').classList.remove('hidden');
    if (coordinatorPin) {
      showCoordinatorWorkspace();
    } else {
      showPinGate();
      setTimeout(() => $('pinInput').focus(), 60);
    }
  }

  function closeDrawer() {
    $('coordinatorOverlay').classList.add('hidden');
  }

  async function activatePlannedStop(stopId, status) {
    try {
      const data = await apiRequest(`/api/stops/${stopId}/activate`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          updatedBy: $('updatedByInput').value.trim()
        })
      });
      renderState(data.state);
      syncFormFromCurrent();
      showToast(status === 'moving' ? 'Updated: Heading to home!' : 'Live location updated!');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deletePlannedStop(stopId) {
    try {
      const data = await apiRequest(`/api/stops/${stopId}`, { method: 'DELETE' });
      renderState(data.state);
      showToast('Home removed from route');
    } catch (err) {
      showToast(err.message);
    }
  }

  // Hero 3D Micro-Tilt & Specular Spotlight
  function initHeroSpotlight() {
    const hero = $('heroCard');
    if (!hero || !window.matchMedia('(pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    hero.addEventListener('mousemove', (e) => {
      const rect = hero.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rx = ((y / rect.height) - 0.5) * -3.2;
      const ry = ((x / rect.width) - 0.5) * 3.2;
      hero.style.setProperty('--mx', `${x}px`);
      hero.style.setProperty('--my', `${y}px`);
      hero.style.transform = `perspective(1200px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    });

    hero.addEventListener('mouseleave', () => {
      hero.style.transform = 'perspective(1200px) rotateX(0deg) rotateY(0deg)';
    });
  }

  // 60fps Canvas 2D Motion Graphics Engine (Bokeh Embers, Starlight, Harmonic Ribbons)
  function initMotionCanvas() {
    const canvas = $('motionCanvas');
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let pointerX = 0.5;
    let pointerY = 0.3;
    let time = 0;

    const particles = Array.from({ length: 46 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.1 + Math.random() * 2.8,
      vx: (Math.random() - 0.5) * 0.00022,
      vy: -0.00018 - Math.random() * 0.00032,
      phase: Math.random() * Math.PI * 2,
      depth: 0.35 + Math.random() * 0.85,
      gold: i % 3 !== 0
    }));

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      pointerX = e.clientX / Math.max(1, width);
      pointerY = e.clientY / Math.max(1, height);
    });

    resize();

    function drawWaveRibbon(yBase, amp, freq, speed, color, lineWidth) {
      ctx.beginPath();
      for (let x = 0; x <= width; x += 24) {
        const norm = x / Math.max(1, width);
        const y =
          yBase +
          Math.sin(norm * freq + time * speed) * amp +
          Math.cos(norm * (freq * 0.55) - time * (speed * 0.7)) * (amp * 0.45);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }

    function frame() {
      if (!document.hidden) {
        time += 0.016;
        ctx.clearRect(0, 0, width, height);

        const status = document.body.getAttribute('data-status') || 'standby';

        // Subtle animated harmonic waves across the background
        const ribbonColor =
          status === 'singing'
            ? 'rgba(46, 229, 157, 0.09)'
            : status === 'moving'
              ? 'rgba(245, 185, 66, 0.1)'
              : 'rgba(245, 185, 66, 0.05)';

        drawWaveRibbon(height * 0.28, status === 'singing' ? 24 : 14, 5.2, 1.05, ribbonColor, 1.3);
        drawWaveRibbon(height * 0.34, status === 'singing' ? 18 : 10, 4.1, -0.82, 'rgba(255, 214, 120, 0.055)', 1);

        // Floating candlelight bokeh embers
        for (const p of particles) {
          p.x += p.vx + (status === 'moving' ? 0.00028 * p.depth : 0);
          p.y += p.vy;

          if (p.y < -0.04) p.y = 1.04;
          if (p.x < -0.04) p.x = 1.04;
          if (p.x > 1.04) p.x = -0.04;

          const px = p.x * width + (pointerX - 0.5) * 26 * p.depth;
          const py = p.y * height + (pointerY - 0.5) * 18 * p.depth;
          const twinkle = 0.45 + 0.55 * Math.sin(time * 2.1 + p.phase);
          const alpha = twinkle * (status === 'singing' ? 0.58 : 0.42);

          const grad = ctx.createRadialGradient(px, py, 0, px, py, p.r * 4.2);
          if (p.gold) {
            grad.addColorStop(0, `rgba(255, 220, 128, ${alpha})`);
            grad.addColorStop(1, 'rgba(245, 185, 66, 0)');
          } else {
            grad.addColorStop(0, `rgba(74, 242, 178, ${alpha * 0.85})`);
            grad.addColorStop(1, 'rgba(46, 229, 157, 0)');
          }

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, p.r * 4.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  // Event listeners
  $('openCoordinatorBtn').addEventListener('click', openDrawer);
  $('closeCoordinatorBtn').addEventListener('click', closeDrawer);
  $('coordinatorOverlay').addEventListener('click', (e) => {
    if (e.target === $('coordinatorOverlay')) closeDrawer();
  });

  $('refreshBtn').addEventListener('click', () => {
    const icon = $('refreshIcon');
    icon.classList.remove('is-spinning');
    void icon.offsetWidth;
    icon.classList.add('is-spinning');
    fetchLatestState(true);
  });

  $('copyLocationBtn').addEventListener('click', async () => {
    if (!appState || !appState.current) return;
    const c = appState.current;
    const link = buildGoogleMapsUrl(c);
    const parts = [
      `Carol Location: ${c.houseName}`,
      c.address ? `Address: ${c.address}` : '',
      c.note ? `Note: ${c.note}` : '',
      link ? `Navigate: ${link}` : ''
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(parts.join('\n'));
      $('copyBtnText').textContent = 'Copied!';
      showToast('Location details copied');
      setTimeout(() => {
        $('copyBtnText').textContent = 'Copy Details';
      }, 2000);
    } catch {
      showToast('Could not copy to clipboard');
    }
  });

  $('pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const candidate = $('pinInput').value.trim();
    const errorEl = $('pinError');
    errorEl.classList.add('hidden');

    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: candidate })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        errorEl.textContent = data.error || 'Incorrect PIN.';
        errorEl.classList.remove('hidden');
        return;
      }
      coordinatorPin = candidate;
      sessionStorage.setItem(PIN_STORAGE_KEY, coordinatorPin);
      showCoordinatorWorkspace();
    } catch {
      errorEl.textContent = 'Network error while verifying PIN.';
      errorEl.classList.remove('hidden');
    }
  });

  // Sliding Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.index || 0);
      $('tabSlider').style.transform = `translateX(${idx * 100}%)`;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.id === btn.dataset.tab);
      });
    });
  });

  // Status chips
  document.querySelectorAll('#statusChips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedStatus = chip.dataset.status;
      updateStatusChipsUI();
    });
  });

  // Clear planned-stop link when typing a custom house manually
  ['houseNameInput', 'addressInput'].forEach((id) => {
    $(id).addEventListener('input', () => {
      activeStopIdForForm = null;
    });
  });

  // Quick note chips
  document.querySelectorAll('.mini-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('noteInput').value = chip.dataset.note;
    });
  });

  // GPS capture
  $('grabGpsBtn').addEventListener('click', () => {
    const gpsText = $('grabGpsText');
    const gpsHint = $('gpsStatusText');
    const icon = $('gpsBtnIcon');

    if (!navigator.geolocation) {
      gpsHint.textContent = 'GPS is not supported on this device/browser.';
      return;
    }

    gpsText.textContent = 'Locking GPS Signal...';
    icon.classList.add('is-spinning');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        icon.classList.remove('is-spinning');
        const lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        const acc = Math.round(pos.coords.accuracy || 0);
        $('latInput').value = lat;
        $('lngInput').value = lng;
        $('mapsUrlInput').value = '';
        gpsText.textContent = 'GPS Pin Locked ✓';
        gpsHint.textContent = `Locked at ${lat.toFixed(5)}, ${lng.toFixed(5)} (±${acc}m)`;
        setTimeout(() => {
          gpsText.textContent = 'Use My Current GPS Location';
        }, 2500);
      },
      (err) => {
        icon.classList.remove('is-spinning');
        gpsText.textContent = 'Use My Current GPS Location';
        gpsHint.textContent =
          err.code === 1
            ? 'Location permission denied. Enable GPS or paste a Google Maps link below.'
            : 'Could not read GPS right now. You can paste a Google Maps link or address.';
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
    );
  });

  // Auto-parse coordinates when pasting Google Maps URL
  $('mapsUrlInput').addEventListener('input', () => {
    const url = $('mapsUrlInput').value.trim();
    const patterns = [
      /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
      /[?&](?:q|query|destination|ll|daddr)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
      /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
    ];
    for (const regex of patterns) {
      const m = url.match(regex);
      if (m) {
        $('latInput').value = m[1];
        $('lngInput').value = m[2];
        $('gpsStatusText').textContent = 'Coordinates extracted from Google Maps link!';
        break;
      }
    }
  });

  // Publish live location
  $('locationForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = $('locationFormMsg');
    feedback.classList.add('hidden');
    feedback.classList.remove('is-error');

    const payload = {
      houseName: $('houseNameInput').value.trim(),
      address: $('addressInput').value.trim(),
      mapsUrl: $('mapsUrlInput').value.trim(),
      lat: $('latInput').value ? Number($('latInput').value) : null,
      lng: $('lngInput').value ? Number($('lngInput').value) : null,
      status: selectedStatus,
      note: $('noteInput').value.trim(),
      updatedBy: $('updatedByInput').value.trim(),
      activeStopId: activeStopIdForForm
    };

    try {
      const data = await apiRequest('/api/location', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      renderState(data.state);
      feedback.textContent = 'Live location broadcast to all joiners!';
      feedback.classList.remove('hidden');
      showToast('Live carol location updated!');
    } catch (err) {
      feedback.textContent = err.message;
      feedback.classList.add('is-error');
      feedback.classList.remove('hidden');
    }
  });

  // Jump to next planned stop
  $('jumpNextStopBtn').addEventListener('click', () => {
    const stopId = $('jumpNextStopBtn').dataset.stopId;
    if (stopId) activatePlannedStop(stopId, 'singing');
  });

  // Add planned stop
  $('addStopForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiRequest('/api/stops', {
        method: 'POST',
        body: JSON.stringify({
          houseName: $('stopHouseInput').value.trim(),
          address: $('stopAddressInput').value.trim(),
          mapsUrl: $('stopMapsInput').value.trim()
        })
      });
      renderState(data.state);
      $('addStopForm').reset();
      showToast('Added home to route');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Save titles
  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          churchName: $('churchNameInput').value.trim(),
          groupName: $('groupNameInput').value.trim()
        })
      });
      renderState(data.state);
      showToast('Titles updated');
    } catch (err) {
      showToast(err.message);
    }
  });

  // Session resets
  $('resetKeepStopsBtn').addEventListener('click', async () => {
    try {
      const data = await apiRequest('/api/reset', {
        method: 'POST',
        body: JSON.stringify({ keepStops: true })
      });
      renderState(data.state);
      syncFormFromCurrent();
      showToast('Active session reset (planned homes kept)');
    } catch (err) {
      showToast(err.message);
    }
  });

  $('resetAllBtn').addEventListener('click', async () => {
    try {
      const data = await apiRequest('/api/reset', {
        method: 'POST',
        body: JSON.stringify({ keepStops: false })
      });
      renderState(data.state);
      syncFormFromCurrent();
      showToast('Session fully reset for a new night');
    } catch (err) {
      showToast(err.message);
    }
  });

  $('lockCoordinatorBtn').addEventListener('click', () => {
    coordinatorPin = '';
    sessionStorage.removeItem(PIN_STORAGE_KEY);
    showPinGate();
    showToast('Coordinator panel locked');
  });

  setInterval(() => {
    if (appState && appState.current) {
      updateFreshnessVisual(appState.current.updatedAt);
    }
  }, 15000);

  setInterval(() => {
    fetchLatestState(false);
  }, 30000);

  // Boot
  initMotionCanvas();
  initHeroSpotlight();
  fetchLatestState(false);
  connectLiveStream();
})();
