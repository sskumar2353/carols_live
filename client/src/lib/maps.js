export function buildGoogleMapsDirUrl(lat, lng, address, mapsUrl = '') {
  if (typeof lat === 'number' && typeof lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
  if (mapsUrl) return mapsUrl;
  if (address) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
  }
  return '';
}

export function buildGoogleMapsViewUrl(lat, lng, address, mapsUrl = '') {
  if (mapsUrl) return mapsUrl;
  if (typeof lat === 'number' && typeof lng === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  if (address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }
  return '';
}

export function buildWhatsAppShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function shareViaWhatsApp({ title, message, publicUrl }) {
  const url = publicUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const fullText = [title, message, `Live Tracker: ${url}`].filter(Boolean).join('\n');
  window.open(buildWhatsAppShareUrl(fullText), '_blank', 'noopener,noreferrer');
}

export function formatTimeAgo(isoString) {
  if (!isoString) return 'Updated recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 30) return 'Updated just now';
  if (diffSec < 60) return `Updated ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Updated ${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `Updated ${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
}

export function formatClock(isoString, timezone = 'Asia/Kolkata') {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

export function formatDisplayDate(yyyyMmDd) {
  if (!yyyyMmDd) return '';
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  if (!y || !m || !d) return yyyyMmDd;
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}
