// BEI trading hours (WIB). Mon–Thu: Sesi I 09:00–12:00, Sesi II 13:00–15:59;
// Fri: Sesi I 09:00–11:30, Sesi II 14:00–15:59. Minutes from midnight.
export const SESSIONS = {
  weekday: [[540, 720], [780, 959]],
  friday: [[540, 690], [840, 959]],
};
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const hhmm = (minutes) => String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');

export function jakartaNow(ms = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export const sessionsFor = (weekday) => (weekday === 5 ? SESSIONS.friday : SESSIONS.weekday);

// Share of the day's trading minutes already elapsed at a given WIB time.
export function sessionProgress(date, time) {
  const blocks = sessionsFor(new Date(date + 'T00:00:00Z').getUTCDay());
  const [h, m] = time.split(':').map(Number);
  const now = h * 60 + m;
  const total = blocks.reduce((sum, [a, b]) => sum + b - a, 0);
  const elapsed = blocks.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(now, b) - a), 0);
  return Math.min(1, elapsed / total);
}

// { state: 'open' | 'break' | 'pre' | 'closed' | 'holiday', label }
// https://www.bankmandiri.co.id/informasi-libur-bursa (KSEI, Dec 2026 / Jan 2027)
// Jadwal BEI 2027: Peng-00169/BEI.POP/09-2026 dan penyesuaian Peng-00171,
// sebagaimana dirujuk https://www.pintu.co.id/blog/libur-bursa-saham dan
// dikonfirmasi daftar publikasi Ajaib & Bareksa (29 Des 2026).
// Tinjau perubahan pengumuman BEI sebelum memperpanjang cakupan.
const holidays = new Set([
  '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-01-05', '2027-02-05',
  '2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-15',
  '2027-03-25', '2027-03-26',
  '2027-05-06', '2027-05-17', '2027-05-18', '2027-05-19', '2027-05-20',
  '2027-06-01', '2027-08-17', '2027-12-24', '2027-12-31',
]);

export function nextTradingDate(date, blocked = holidays, through = '2027-12-31') {
  // Bounded search; never guess Monday when a closure spans several weeks.
  for (let i = 1; i <= 366; i++) {
    const next = new Date(Date.parse(date + 'T00:00:00Z') + i * 86400000);
    const day = next.toISOString().slice(0, 10);
    if (day > through) break;
    if (next.getUTCDay() >= 1 && next.getUTCDay() <= 5 && !blocked.has(day)) return day;
  }
  return null;
}
export function marketStatus({ holiday = false } = {}, ms = Date.now()) {
  const now = jakartaNow(ms);
  holiday ||= holidays.has(now.date);
  const nextOpenDay = () => {
    const date = nextTradingDate(now.date);
    if (!date) return 'jadwal buka belum diketahui';
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    const tomorrow = Date.parse(date) - Date.parse(now.date) === 86400000;
    return 'buka ' + (tomorrow ? 'besok' : DAYS[weekday]) + ' 09:00';
  };
  const until = (minutes) => {
    const left = minutes - now.minutes;
    return left >= 60 ? Math.floor(left / 60) + ' j ' + (left % 60) + ' mnt lagi' : left + ' mnt lagi';
  };
  if (now.weekday === 0 || now.weekday === 6) return { state: 'closed', label: 'Pasar tutup · ' + nextOpenDay() };
  const [[s1, e1], [s2, e2]] = sessionsFor(now.weekday);
  if (holiday) return { state: 'holiday', label: 'Libur bursa · ' + nextOpenDay() };
  if (now.minutes < s1) return { state: 'pre', label: 'Belum buka · Sesi I ' + hhmm(s1) + ' · ' + until(s1) };
  if (now.minutes < e1) return { state: 'open', label: 'Sesi I berjalan · tutup ' + hhmm(e1) };
  if (now.minutes < s2) return { state: 'break', label: 'Istirahat · Sesi II buka ' + hhmm(s2) + ' · ' + until(s2) };
  if (now.minutes < e2) return { state: 'open', label: 'Sesi II berjalan · tutup ' + hhmm(e2) };
  return { state: 'closed', label: 'Pasar tutup · ' + nextOpenDay() };
}
