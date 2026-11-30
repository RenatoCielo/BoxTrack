import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const colors = ['#b21f32', '#d6a94b', '#4f7d68', '#66839a', '#9a6b55'];
const attendanceLabels = {
  PRESENT: 'Presentes',
  ABSENT: 'Ausentes',
  LATE: 'Atrasos',
  JUSTIFIED: 'Justificados',
};
const membershipLabels = {
  PENDING: 'Pendientes',
  ACTIVE: 'Activos',
  SCHEDULED: 'Programados',
  EXPIRED: 'Vencidos',
  REJECTED: 'Rechazados',
};
const clubLabels = { APPROVED: 'Aprobados', PENDING: 'Pendientes', REJECTED: 'Rechazados' };
const numberFormat = new Intl.NumberFormat('es-CL');

function DonutPanel({ title, data, labelMap, emptyMessage }) {
  const rows = data.map((item) => ({
    ...item,
    name: labelMap[item.status] || item.status,
    value: item.count,
  }));
  const total = rows.reduce((sum, item) => sum + item.value, 0);
  return <section className="surface-panel dashboard-chart-panel">
    <header className="section-heading"><div><p className="eyebrow">DISTRIBUCIÓN</p><h2>{title}</h2></div></header>
    {total ? <div className="dashboard-donut-layout">
      <div className="dashboard-donut">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={3} stroke="none">
              {rows.map((entry, index) => <Cell key={entry.status} fill={colors[index % colors.length]} />)}
            </Pie>
            <Tooltip formatter={(value) => numberFormat.format(value)} />
          </PieChart>
        </ResponsiveContainer>
        <strong>{numberFormat.format(total)}</strong>
      </div>
      <ul className="dashboard-legend">{rows.map((entry, index) => <li key={entry.status}><i style={{ backgroundColor: colors[index % colors.length] }} /><span>{entry.name}</span><strong>{numberFormat.format(entry.value)}</strong></li>)}</ul>
    </div> : <div className="empty-state dashboard-chart-empty">{emptyMessage}</div>}
  </section>;
}

export function DashboardVisuals({ summary, global = false }) {
  const attendanceTrend = summary.attendance_trend || [];
  const clubs = summary.club_breakdown || [];
  return <div className="dashboard-visuals">
    <section className="surface-panel dashboard-chart-panel dashboard-trend-panel">
      <header className="section-heading"><div><p className="eyebrow">TENDENCIA</p><h2>Asistencia registrada</h2></div><span className="dashboard-chart-caption">{summary.period_days} días</span></header>
      {attendanceTrend.some((item) => item.attendance > 0) ? <div className="dashboard-bar-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={attendanceTrend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--ink-soft)' }} axisLine={false} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--ink-soft)' }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(value) => [numberFormat.format(value), 'Asistencias']} />
            <Bar dataKey="attendance" fill="#b21f32" radius={[4, 4, 0, 0]} maxBarSize={34} />
          </BarChart>
        </ResponsiveContainer>
      </div> : <div className="empty-state dashboard-chart-empty">No hay asistencias registradas en este período.</div>}
    </section>
    <DonutPanel title="Asistencia" data={summary.attendance_by_status || []} labelMap={attendanceLabels} emptyMessage="No hay registros para mostrar." />
    <DonutPanel title="Planes" data={summary.memberships_by_status || []} labelMap={membershipLabels} emptyMessage="Todavía no hay membresías." />
    {global && <DonutPanel title="Estado de gimnasios" data={summary.clubs_by_status || []} labelMap={clubLabels} emptyMessage="No hay gimnasios para estos filtros." />}
    {global && !summary.selected_club_id && <section className="surface-panel dashboard-chart-panel dashboard-club-chart-panel">
      <header className="section-heading"><div><p className="eyebrow">COMPARATIVA</p><h2>Actividad por gimnasio</h2></div></header>
      {clubs.length ? <div className="dashboard-bar-chart dashboard-club-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={clubs} margin={{ top: 8, right: 8, left: -18, bottom: 30 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line)" />
            <XAxis dataKey="name" interval={0} angle={-20} textAnchor="end" height={58} tick={{ fontSize: 9, fill: 'var(--ink-soft)' }} axisLine={false} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--ink-soft)' }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(value, key) => [numberFormat.format(value), ({ active_athletes: 'Deportistas activos', trainings: 'Clases', attendance: 'Asistencias' })[key] || key]} />
            <Legend formatter={(key) => ({ active_athletes: 'Deportistas', trainings: 'Clases', attendance: 'Asistencias' })[key] || key} />
            <Bar dataKey="active_athletes" fill="#4f7d68" radius={[3, 3, 0, 0]} />
            <Bar dataKey="trainings" fill="#d6a94b" radius={[3, 3, 0, 0]} />
            <Bar dataKey="attendance" fill="#b21f32" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div> : <div className="empty-state dashboard-chart-empty">No hay actividad para comparar con estos filtros.</div>}
    </section>}
  </div>;
}
