import {useEffect, useState} from 'react';
import {useAuth} from '../lib/authContext';
import {fetchCapacity, type CapacityReport} from '../lib/hiringApi';

export function FreeTierAlert() {
  const {user} = useAuth();
  const [report, setReport] = useState<CapacityReport | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (user?.role !== 'super_admin') return;
    let alive = true;
    let enabled = false;
    const load = async () => {
      try {
        const result = await fetchCapacity();
        if (!alive) return;
        enabled = result.enabled;
        setReport(result.capacity);
        setUnavailable(enabled && !result.capacity);
      } catch {
        if (alive && enabled) setUnavailable(true);
      }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [user?.role]);
  if (user?.role !== 'super_admin') return null;
  const stale = report && Date.now() - Date.parse(report.checkedAt) > 60000;
  if (!unavailable && !stale && !['warning', 'paused'].includes(report?.state || '')) return null;
  return <aside role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
    <p className="font-semibold">Server capacity warning</p>
    <p className="mt-1">{unavailable || stale ? 'We cannot check server capacity right now, or the readings are out of date. Please check that resume processing is running.' : report?.reasons.join(' ')}</p>
    <p className="mt-1 text-xs">Go to Administration → System Health for details. 30% of capacity is always kept in reserve, and the server does not grow on its own.</p>
  </aside>;
}
