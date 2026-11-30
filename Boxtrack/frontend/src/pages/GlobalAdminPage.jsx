import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, ImagePlus, Save, ShieldAlert, ShieldCheck, Users, X, Building2, ClipboardCheck } from 'lucide-react';
import { api, getErrorMessage, readCollection } from '../services/api';
import { DashboardVisuals } from './DashboardVisuals';
import { Link } from 'react-router-dom';

const today = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
};
const localDateString = (date) => {
  const value = new Date(date);
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 10);
};
const activityLabels = { TECHNICAL: 'Técnica', TACTICAL: 'Táctica', PHYSICAL: 'Preparación física', SPARRING: 'Sparring', COMPETITION: 'Preparación competitiva' };
const numberFormat = new Intl.NumberFormat('es-CL');

export function GlobalAdminPage() {
  const [clubs, setClubs] = useState([]);
  const [allClubs, setAllClubs] = useState([]);
  const [selectedClubId, setSelectedClubId] = useState('');
  const [dashboardClubId, setDashboardClubId] = useState('');
  const [dashboardClubStatus, setDashboardClubStatus] = useState('');
  const [dashboardPeriod, setDashboardPeriod] = useState(30);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [dashboardError, setDashboardError] = useState('');
  const [agendaView, setAgendaView] = useState('WEEK');
  const [agendaAnchor, setAgendaAnchor] = useState(today);
  const [agendaTrainings, setAgendaTrainings] = useState([]);
  const [agendaLoading, setAgendaLoading] = useState(false);
  const [agendaError, setAgendaError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [siteSettings, setSiteSettings] = useState({ headline: '', intro: '' });
  const [promotionImage, setPromotionImage] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [showcaseBusy, setShowcaseBusy] = useState(false);
  const [showcaseNotice, setShowcaseNotice] = useState('');
  const [showcaseError, setShowcaseError] = useState('');
  const [imagePreview, setImagePreview] = useState('');

  useEffect(() => {
    let active = true;
    readCollection('/clubs/pending/')
      .then((data) => {
        if (active) setClubs(data);
      })
      .catch(() => {
        if (active) setError('No se pudieron cargar los clubes pendientes.');
      });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    readCollection('/clubs/')
      .then((data) => {
        if (!active) return;
        setAllClubs(data);
        setSelectedClubId((current) => current || (data[0] ? String(data[0].id) : ''));
      })
      .catch((requestError) => {
        if (active) setAgendaError(getErrorMessage(requestError));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setDashboardError('');
    api.get('/dashboard/', {
      params: {
        period: dashboardPeriod,
        club_id: dashboardClubId,
        club_status: dashboardClubStatus,
      },
    }).then(({ data }) => {
      if (active) setDashboardSummary(data);
    }).catch((requestError) => {
      if (active) setDashboardError(getErrorMessage(requestError));
    });
    return () => { active = false; };
  }, [dashboardClubId, dashboardClubStatus, dashboardPeriod]);

  useEffect(() => {
    if (!selectedClubId) {
      setAgendaTrainings([]);
      return undefined;
    }
    let active = true;
    setAgendaLoading(true);
    setAgendaError('');
    readCollection(`/trainings/?club_id=${selectedClubId}`)
      .then((data) => {
        if (active) setAgendaTrainings(data.filter((training) => training.status === 'SCHEDULED'));
      })
      .catch((requestError) => {
        if (active) setAgendaError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setAgendaLoading(false);
      });
    return () => { active = false; };
  }, [selectedClubId]);

  useEffect(() => {
    let active = true;
    api.get('/clubs/site-showcase/')
      .then(({ data }) => {
        if (!active) return;
        setSiteSettings({ headline: data.headline || '', intro: data.intro || '' });
        setPromotionImage(data.promotion_image || '');
      })
      .catch((requestError) => {
        if (active) setShowcaseError(getErrorMessage(requestError));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview('');
      return undefined;
    }
    const preview = URL.createObjectURL(imageFile);
    setImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [imageFile]);

  const updateClubStatus = async (clubId, status) => {
    setBusy(true);
    setError('');
    try {
      await api.patch(`/clubs/${clubId}/review/`, {
        verification_status: status,
        verification_note: status === 'APPROVED'
          ? 'Club aprobado por validación global.'
          : 'Club rechazado por validación global.'
      });
      setClubs((current) => current.filter((club) => club.id !== clubId));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const saveShowcase = async (event) => {
    event.preventDefault();
    setShowcaseBusy(true);
    setShowcaseError('');
    setShowcaseNotice('');
    try {
      const payload = new FormData();
      payload.append('headline', siteSettings.headline);
      payload.append('intro', siteSettings.intro);
      if (imageFile) payload.append('promotion_image', imageFile);
      if (removeImage) payload.append('remove_promotion_image', 'true');
      const { data } = await api.patch('/clubs/site-showcase/', payload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setSiteSettings({ headline: data.headline || '', intro: data.intro || '' });
      setPromotionImage(data.promotion_image || '');
      setImageFile(null);
      setRemoveImage(false);
      setShowcaseNotice('La promoción de la portada pública quedó actualizada.');
    } catch (requestError) {
      setShowcaseError(getErrorMessage(requestError));
    } finally {
      setShowcaseBusy(false);
    }
  };

  const selectImage = (event) => {
    const file = event.target.files?.[0];
    setShowcaseError('');
    if (file && file.size > 8 * 1024 * 1024) {
      setShowcaseError('La imagen promocional no puede superar los 8 MB.');
      event.target.value = '';
      return;
    }
    setImageFile(file || null);
    setRemoveImage(false);
  };
  const previewSource = imagePreview || (removeImage ? '/fight-night-default.svg' : promotionImage || '/fight-night-default.svg');
  const agendaStartDate = new Date(`${agendaAnchor}T12:00:00`);
  if (agendaView === 'WEEK') agendaStartDate.setDate(agendaStartDate.getDate() - ((agendaStartDate.getDay() + 6) % 7));
  else agendaStartDate.setDate(1);
  const agendaEndDate = new Date(agendaStartDate);
  if (agendaView === 'WEEK') agendaEndDate.setDate(agendaEndDate.getDate() + 6);
  else agendaEndDate.setMonth(agendaEndDate.getMonth() + 1, 0);
  const agendaStart = localDateString(agendaStartDate);
  const agendaEnd = localDateString(agendaEndDate);
  const agendaDates = Array.from({ length: Math.round((agendaEndDate - agendaStartDate) / 86400000) + 1 }, (_, index) => {
    const date = new Date(agendaStartDate);
    date.setDate(date.getDate() + index);
    return localDateString(date);
  });
  const changeAgenda = (direction) => {
    const date = new Date(`${agendaAnchor}T12:00:00`);
    if (agendaView === 'WEEK') date.setDate(date.getDate() + direction * 7);
    else date.setMonth(date.getMonth() + direction, 1);
    setAgendaAnchor(localDateString(date));
  };
  const agendaLabel = agendaView === 'WEEK'
    ? `${new Date(`${agendaStart}T12:00:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })} – ${agendaEndDate.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}`
    : agendaStartDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  const selectedClub = allClubs.find((club) => String(club.id) === selectedClubId);

  return (
    <section className="page-stack">
      <header className="page-heading">
        <div>
          <p className="eyebrow">ADMINISTRACIÓN GLOBAL</p>
          <h1>Panel de control</h1>
          <p className="page-description">Actividad global, rendimiento por gimnasio y solicitudes de revisión.</p>
        </div>
      </header>

      {error && <div className="notice notice-error">{error}</div>}

      <section className="global-dashboard-section">
        <div className="dashboard-toolbar global-dashboard-filters">
          <label className="field-label"><span>Gimnasio</span><select className="control" value={dashboardClubId} onChange={(event) => setDashboardClubId(event.target.value)}><option value="">Todos los gimnasios</option>{allClubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</select></label>
          <label className="field-label"><span>Estado del gimnasio</span><select className="control" value={dashboardClubStatus} onChange={(event) => setDashboardClubStatus(event.target.value)}><option value="">Todos los estados</option><option value="APPROVED">Aprobados</option><option value="PENDING">Pendientes</option><option value="REJECTED">Rechazados</option></select></label>
          <label className="field-label"><span>Período</span><select className="control" value={dashboardPeriod} onChange={(event) => setDashboardPeriod(Number(event.target.value))}><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option><option value={365}>Últimos 12 meses</option></select></label>
        </div>
        {dashboardError && <div className="notice notice-error" role="alert">{dashboardError}</div>}
        <div className="dashboard-metrics">
          <article className="metric-card"><div className="metric-icon tone-green"><Building2 size={19} /></div><div><span>Gimnasios</span><strong>{dashboardSummary ? numberFormat.format(dashboardSummary.clubs_total) : '—'}</strong></div><span className="metric-caption">{dashboardSummary ? `${numberFormat.format(dashboardSummary.clubs_active)} activos` : 'Cargando...'}</span></article>
          <article className="metric-card"><div className="metric-icon tone-red"><Users size={19} /></div><div><span>Deportistas activos</span><strong>{dashboardSummary ? numberFormat.format(dashboardSummary.athletes_active) : '—'}</strong></div><span className="metric-caption">Según filtros</span></article>
          <article className="metric-card"><div className="metric-icon tone-blue"><CalendarDays size={19} /></div><div><span>Clases en el período</span><strong>{dashboardSummary ? numberFormat.format(dashboardSummary.trainings_total) : '—'}</strong></div><span className="metric-caption">Últimos {dashboardPeriod} días</span></article>
          <article className="metric-card"><div className="metric-icon tone-gold"><ClipboardCheck size={19} /></div><div><span>Asistencia positiva</span><strong>{dashboardSummary ? `${dashboardSummary.attendance_rate}%` : '—'}</strong></div><span className="metric-caption">Solicitudes pendientes: {dashboardSummary ? dashboardSummary.memberships_pending : '—'}</span></article>
        </div>
        {dashboardSummary && <DashboardVisuals summary={dashboardSummary} global />}
        <div className="global-review-shortcut"><div><strong>Revisión de gimnasios</strong><span>{clubs.length} solicitudes esperan validación.</span></div><Link className="button button-secondary" to="#club-review">Ver solicitudes</Link></div>
      </section>

      <form className="surface-panel global-showcase-panel" onSubmit={saveShowcase}>
        <header className="section-heading"><div><p className="eyebrow">PORTADA PÚBLICA</p><h2>Promoción de próximos combates</h2></div><ImagePlus size={20} /></header>
        <p className="page-description">Esta imagen aparece junto a los próximos encuentros confirmados. Si no subes una propia, la portada usa la ilustración BOXTRACK predeterminada.</p>
        <div className="global-showcase-preview"><img src={previewSource} alt="Vista previa de promoción de combates" /><span>{imagePreview ? 'VISTA PREVIA' : promotionImage && !removeImage ? 'IMAGEN ACTUAL' : 'IMAGEN PREDETERMINADA'}</span></div>
        <div className="global-showcase-fields">
          <label className="field-label"><span>Título de la promoción</span><input className="control" maxLength="180" value={siteSettings.headline} onChange={(event) => setSiteSettings({ ...siteSettings, headline: event.target.value })} placeholder="Próximos combates" /></label>
          <label className="field-label"><span>Mensaje breve</span><textarea className="control" rows="2" maxLength="300" value={siteSettings.intro} onChange={(event) => setSiteSettings({ ...siteSettings, intro: event.target.value })} placeholder="Encuentros confirmados por gimnasios de nuestra comunidad." /></label>
        </div>
        <div className="global-showcase-actions">
          <label className="button button-secondary global-showcase-upload"><ImagePlus size={16} />{imageFile ? imageFile.name : 'Cambiar imagen'}<input type="file" accept="image/*" onChange={selectImage} /></label>
          {promotionImage && !removeImage && <button type="button" className="button button-secondary" onClick={() => { setImageFile(null); setRemoveImage(true); }}><X size={15} /> Usar imagen predeterminada</button>}
          <button className="button primary-btn" disabled={showcaseBusy}><Save size={16} />{showcaseBusy ? 'Guardando...' : 'Guardar promoción'}</button>
        </div>
        {showcaseNotice && <div className="notice notice-success" role="status">{showcaseNotice}</div>}
        {showcaseError && <div className="notice notice-error" role="alert">{showcaseError}</div>}
      </form>

      <section className="surface-panel global-agenda-panel">
        <header className="section-heading"><div><p className="eyebrow">AGENDA POR GIMNASIO</p><h2>Horarios y clases</h2></div><CalendarDays size={20} /></header>
        <div className="global-agenda-controls">
          <label className="field-label"><span>Gimnasio</span><select className="control" value={selectedClubId} onChange={(event) => setSelectedClubId(event.target.value)}><option value="">Selecciona un gimnasio</option>{allClubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</select></label>
          <div className="public-agenda-view-toggle" role="group" aria-label="Período de agenda"><button type="button" className={agendaView === 'WEEK' ? 'active' : ''} onClick={() => setAgendaView('WEEK')}>Semana</button><button type="button" className={agendaView === 'MONTH' ? 'active' : ''} onClick={() => setAgendaView('MONTH')}>Mes</button></div>
          <div className="public-agenda-navigation"><button type="button" className="icon-button" onClick={() => changeAgenda(-1)} aria-label="Período anterior"><ChevronLeft size={18} /></button><strong>{agendaLabel}</strong><button type="button" className="icon-button" onClick={() => changeAgenda(1)} aria-label="Período siguiente"><ChevronRight size={18} /></button><button type="button" className="button button-secondary" onClick={() => setAgendaAnchor(today())}>Hoy</button></div>
        </div>
        {selectedClub && <p className="global-agenda-club-name">{selectedClub.name}</p>}
        {agendaError && <div className="notice notice-error" role="alert">{agendaError}</div>}
        {agendaLoading ? <div className="empty-state">Cargando agenda del gimnasio...</div> : selectedClubId ? <div className={`public-agenda-grid ${agendaView === 'MONTH' ? 'is-month' : ''}`}>
          {agendaView === 'MONTH' && Array.from({ length: (agendaStartDate.getDay() + 6) % 7 }, (_, index) => <span className="public-agenda-cell public-agenda-spacer" key={`spacer-${index}`} />)}
          {agendaDates.map((dateValue) => {
            const date = new Date(`${dateValue}T12:00:00`);
            const dayTrainings = agendaTrainings.filter((training) => training.scheduled_date === dateValue);
            return <article className={`public-agenda-cell${dayTrainings.length ? ' has-classes' : ''}`} key={dateValue}><header><span>{date.toLocaleDateString('es-CL', { weekday: 'short' })}</span><strong>{date.getDate()}</strong></header><div>{dayTrainings.map((training) => <div className="public-agenda-class" key={training.id}><strong>{training.title}</strong><span><Clock3 size={13} />{training.start_time.slice(0, 5)} · {training.duration_minutes} min</span><small>{activityLabels[training.activity_type] || training.activity_type} · <Users size={12} /> {training.reserved_count}/{training.capacity}</small></div>)}</div></article>;
          })}
        </div> : <div className="empty-state">Selecciona un gimnasio para consultar su agenda.</div>}
      </section>

      <div id="club-review" className="global-review-section">
      {!clubs.length ? (
        <div className="empty-state">No hay clubes pendientes de revisión.</div>
      ) : (
        <div className="surface-panel">
          <div className="stacked-list">
            {clubs.map((club) => (
              <article className="agenda-row" key={club.id}>
                <div className="agenda-info">
                  <strong>{club.name}</strong>
                  <span>RUT: {club.legal_rut || 'Sin RUT'} · Representante: {club.legal_representative_name || 'Sin datos'}</span>
                  <span>Correo: {club.email || 'Sin correo'} · Registrado: {new Date(club.created_at).toLocaleDateString('es-CL')}</span>
                </div>
                <div className="inline-actions">
                  <button className="button button-secondary" onClick={() => updateClubStatus(club.id, 'REJECTED')} disabled={busy}>
                    <ShieldAlert size={16} /> Rechazar
                  </button>
                  <button className="button primary-btn" onClick={() => updateClubStatus(club.id, 'APPROVED')} disabled={busy}>
                    <ShieldCheck size={16} /> Aprobar
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
