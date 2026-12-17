function parsePlannedTimeToMysqlTime(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  // Match 24-hour HH:MM or HH:MM:SS
  let m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    const sec = m[3] ? Number(m[3]) : 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59 && sec >= 0 && sec <= 59) {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    }
    return null;
  }

  // Match 12-hour "7:30 PM" or "12:15 AM"
  m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    const period = m[3].toUpperCase();
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    if (period === 'AM') {
      h = h === 12 ? 0 : h;
    } else {
      h = h === 12 ? 12 : h + 12;
    }
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;
  }

  return null;
}

function formatMysqlTime12h(mysqlTime) {
  if (!mysqlTime) return '';
  const parts = String(mysqlTime).split(':');
  const h24 = Number(parts[0]);
  const min = Number(parts[1] || 0);
  if (!Number.isFinite(h24) || !Number.isFinite(min)) return String(mysqlTime);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(min).padStart(2, '0')} ${period}`;
}

module.exports = {
  parsePlannedTimeToMysqlTime,
  formatMysqlTime12h
};
