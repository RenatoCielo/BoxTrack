import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, ExternalLink, Mail, MapPin, Phone, Upload, Users, X } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';
import { brandColorOnLightSurface, brandSurfaceWithReadableText } from '../utils/brandColors';

const formatCLP = (amount) => new Intl.NumberFormat('es-CL', {
  style: 'currency',
  currency: 'CLP',
  maximumFractionDigits: 0
}).format(Number(amount));

const localDateString = (date) => {
  const local = new Date(date);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 10);
};
const today = () => localDateString(new Date());

function agendaRange(view, anchor) {
  const start = new Date(`${anchor}T12:00:00`);
  if (view === 'WEEK') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  else start.setDate(1);
  const end = new Date(start);
  if (view === 'WEEK') end.setDate(end.getDate() + 6);
  else end.setMonth(end.getMonth() + 1, 0);
  return { start: localDateString(start), end: localDateString(end) };
}

export function PublicClubPage() {
  const { id } = useParams();
  const [club, setClub] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [signupValues, setSignupValues] = useState({
    username: '', email: '', password: '', first_name: '', last_name: '', phone: '', proof: null
  });
  const [signupError, setSignupError] = useState('');
  const [signupNotice, setSignupNotice] = useState('');
  const [signupBusy, setSignupBusy] = useState(false);
  const [agendaView, setAgendaView] = useState('WEEK');
  const [agendaAnchor, setAgendaAnchor] = useState(today);
  const [agendaClasses, setAgendaClasses] = useState([]);
  const [agendaLoading, setAgendaLoading] = useState(true);
  const [agendaError, setAgendaError] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/public/clubs/${id}/`)
      .then(({ data }) => {
        if (active) setClub(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.status === 404
          ? 'Este gimnasio no está disponible públicamente.'
          : getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [id]);

  useEffect(() => {
    let active = true;
    const range = agendaRange(agendaView, agendaAnchor);
    setAgendaLoading(true);
    setAgendaError('');
    api.get(`/public/clubs/${id}/schedule/`, { params: range })
      .then(({ data }) => {
        if (active) setAgendaClasses(data);
      })
      .catch((requestError) => {
        if (active) setAgendaError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setAgendaLoading(false);
      });
    return () => { active = false; };
  }, [id, agendaView, agendaAnchor]);

  if (loading) {
    return <main className="public-site"><div className="public-state">Cargando gimnasio...</div></main>;
  }

  if (error || !club) {
    return (
      <main className="public-site public-detail-page">
        <Link className="public-back-link" to="/"><ArrowLeft size={16} /> Volver a gimnasios</Link>
        <div className="notice notice-error" role="alert">{error || 'No se encontró el gimnasio.'}</div>
      </main>
    );
  }

  const contactHref = club.phone
    ? `tel:${club.phone}`
    : club.email
      ? `mailto:${club.email}`
      : club.website || '';
  const clubBrand = {
    '--boxing-red': brandColorOnLightSurface(club.brand_primary, '#B21F32'),
    '--forest': brandColorOnLightSurface(club.brand_primary, '#B21F32'),
    '--gold': brandColorOnLightSurface(club.brand_accent, '#A67825'),
    '--forest-dark': brandSurfaceWithReadableText(club.brand_surface, '#151518'),
  };
  const submitMembershipRequest = async (event) => {
    event.preventDefault();
    setSignupBusy(true);
    setSignupError('');
    setSignupNotice('');
    const formData = new FormData();
    Object.entries(signupValues).forEach(([key, value]) => {
      if (value !== null && value !== '') formData.append(key, value);
    });
    formData.append('plan', selectedPlan.id);
    try {
      const { data } = await api.post(`/public/clubs/${id}/memberships/`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setSignupNotice(data.detail);
      setSelectedPlan(null);
      setSignupValues({ username: '', email: '', password: '', first_name: '', last_name: '', phone: '', proof: null });
    } catch (requestError) {
      setSignupError(getErrorMessage(requestError));
    } finally {
      setSignupBusy(false);
    }
  };
  const currentAgendaRange = agendaRange(agendaView, agendaAnchor);
  const agendaDates = (() => {
    const start = new Date(`${currentAgendaRange.start}T12:00:00`);
    const end = new Date(`${currentAgendaRange.end}T12:00:00`);
    return Array.from({ length: Math.round((end - start) / 86400000) + 1 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return localDateString(date);
    });
  })();
  const agendaLabel = agendaView === 'WEEK'
    ? `${new Date(`${currentAgendaRange.start}T12:00:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })} – ${new Date(`${currentAgendaRange.end}T12:00:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}`
    : new Date(`${currentAgendaRange.start}T12:00:00`).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  const changeAgenda = (direction) => {
    const date = new Date(`${agendaAnchor}T12:00:00`);
    if (agendaView === 'WEEK') date.setDate(date.getDate() + direction * 7);
    else date.setMonth(date.getMonth() + direction, 1);
    setAgendaAnchor(localDateString(date));
  };

  return (
    <main className="public-site public-detail-page" style={clubBrand}>
      <header className="public-header">
        <Link className="public-brand" to="/" aria-label="BoxTrack, inicio">
          <span className="public-brand-mark">BX</span>
          <span>BOXTRACK</span>
        </Link>
        <Link className="public-login-link" to="/login">Iniciar sesión</Link>
      </header>

      <Link className="public-back-link" to="/"><ArrowLeft size={16} /> Gimnasios</Link>
      <section className="public-detail-hero">
        <div className="public-detail-logo">
          {club.logo ? <img src={club.logo} alt={`Logo de ${club.name}`} /> : <span>BX</span>}
        </div>
        <div className="public-detail-copy">
          <p className="eyebrow">GIMNASIO DE BOXEO</p>
          <h1>{club.name}</h1>
          {club.address && <p className="public-detail-address"><MapPin size={16} />{club.address}</p>}
          {club.description && <p className="public-detail-description">{club.description}</p>}
          {contactHref
            ? <a className="button primary-btn public-contact-button" href={contactHref} target={contactHref.startsWith('http') ? '_blank' : undefined} rel={contactHref.startsWith('http') ? 'noreferrer' : undefined}>Contactar al gimnasio <ArrowRight size={16} /></a>
            : <p className="public-contact-empty">Este gimnasio no tiene un contacto público disponible.</p>}
          {(club.phone || club.email || club.website) && (
            <section className="public-contact-details" style={{ width: '100%', margin: '18px 0 0' }} aria-label="Contacto del gimnasio">
              {club.phone && <a href={`tel:${club.phone}`}><Phone size={16} />{club.phone}</a>}
              {club.email && <a href={`mailto:${club.email}`}><Mail size={16} />{club.email}</a>}
              {club.website && <a href={club.website} target="_blank" rel="noreferrer"><ExternalLink size={16} />Sitio web</a>}
            </section>
          )}
        </div>
      </section>

      <section className="public-agenda-section">
        <header className="public-section-heading">
          <div><p className="eyebrow"><CalendarDays size={14} /> AGENDA ABIERTA</p><h2>Horarios de entrenamiento</h2></div>
          <p>Consulta las clases disponibles de este gimnasio antes de elegir tu plan.</p>
        </header>
        <div className="public-agenda-toolbar">
          <div className="public-agenda-view-toggle" role="group" aria-label="Período de agenda">
            <button type="button" className={agendaView === 'WEEK' ? 'active' : ''} onClick={() => setAgendaView('WEEK')}>Semana</button>
            <button type="button" className={agendaView === 'MONTH' ? 'active' : ''} onClick={() => setAgendaView('MONTH')}>Mes</button>
          </div>
          <div className="public-agenda-navigation"><button type="button" className="icon-button" onClick={() => changeAgenda(-1)} aria-label="Período anterior"><ChevronLeft size={18} /></button><strong>{agendaLabel}</strong><button type="button" className="icon-button" onClick={() => changeAgenda(1)} aria-label="Período siguiente"><ChevronRight size={18} /></button><button type="button" className="button button-secondary" onClick={() => setAgendaAnchor(today())}>Hoy</button></div>
        </div>
        {agendaError && <div className="notice notice-error" role="alert">{agendaError}</div>}
        {agendaLoading ? <div className="public-state">Cargando agenda...</div> : <div className={`public-agenda-grid ${agendaView === 'MONTH' ? 'is-month' : ''}`}>
          {agendaView === 'MONTH' && Array.from({ length: (new Date(`${currentAgendaRange.start}T12:00:00`).getDay() + 6) % 7 }, (_, index) => <span className="public-agenda-cell public-agenda-spacer" key={`spacer-${index}`} />)}
          {agendaDates.map((dateValue) => {
            const date = new Date(`${dateValue}T12:00:00`);
            const dayClasses = agendaClasses.filter((item) => item.scheduled_date === dateValue);
            return <article className={`public-agenda-cell${dayClasses.length ? ' has-classes' : ''}`} key={dateValue}>
              <header><span>{date.toLocaleDateString('es-CL', { weekday: 'short' })}</span><strong>{date.getDate()}</strong></header>
              <div>{dayClasses.map((training) => <div className="public-agenda-class" key={training.id}><strong>{training.title}</strong><span><Clock3 size={13} />{training.start_time.slice(0, 5)} · {training.duration_minutes} min</span><small>{training.activity_label} · <Users size={12} /> {Math.max(0, training.capacity - training.reserved_count)} cupos</small></div>)}</div>
            </article>;
          })}
        </div>}
        {!agendaLoading && !agendaError && !agendaClasses.length && <div className="public-state">No hay clases programadas en este período.</div>}
      </section>

      <section className="public-plan-section">
        <header className="public-section-heading">
          <div><p className="eyebrow">ENTRENAMIENTO</p><h2>Planes disponibles</h2></div>
          <p>Elige tu plan, envía el comprobante de transferencia y el gimnasio confirmará tu ingreso.</p>
        </header>
        {signupNotice && <div className="notice notice-success" role="status">{signupNotice}<button className="icon-button" onClick={() => setSignupNotice('')} aria-label="Cerrar aviso"><X size={15} /></button></div>}
        {!club.plans?.length ? (
          <div className="public-state">Este gimnasio aún no tiene planes publicados.</div>
        ) : (
          <div className="public-plan-grid">
            {club.plans.map((plan) => (
              <article className="public-plan-card" key={plan.id}>
                <p className="public-plan-duration">{plan.duration}</p>
                <h3>{plan.name}</h3>
                {plan.is_premium && <span className="status-tag">PREMIUM</span>}
                {plan.description && <p className="public-plan-description">{plan.description}</p>}
                <p className="public-plan-description">{plan.classes_per_week == null ? 'Clases ilimitadas por semana · Premium' : `${plan.classes_per_week} clases por semana`}</p>
                <strong className="public-plan-price">{formatCLP(plan.price)}</strong>
                <button className="button primary-btn" disabled={!club.bank_transfer_instructions} onClick={() => { setSelectedPlan(plan); setSignupError(''); }}>
                  Solicitar ingreso <ArrowRight size={16} />
                </button>
              </article>
            ))}
          </div>
        )}
        {club.plans?.length > 0 && !club.bank_transfer_instructions && <p className="notice notice-error">Este gimnasio todavía no ha configurado sus datos de transferencia. Contacta directamente para inscribirte.</p>}
        {club.bank_transfer_instructions && <aside className="surface-panel membership-payment-details"><p className="eyebrow">PAGO POR TRANSFERENCIA</p><p>{club.bank_transfer_instructions}</p><small>La solicitud queda pendiente hasta que el administrador valide el comprobante.</small></aside>}
      </section>

      <footer className="public-footer">BOXTRACK <span>Inscripción con revisión manual del comprobante por el gimnasio.</span></footer>
      {selectedPlan && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !signupBusy) setSelectedPlan(null); }}>
        <section className="form-dialog membership-dialog" role="dialog" aria-modal="true" aria-labelledby="membership-title">
          <header className="dialog-heading"><div><p className="eyebrow">SOLICITUD DE INGRESO</p><h2 id="membership-title">{selectedPlan.name}</h2><p className="page-description">{formatCLP(selectedPlan.price)} · {selectedPlan.duration} · {selectedPlan.classes_per_week == null ? 'Clases ilimitadas' : `${selectedPlan.classes_per_week} por semana`}</p></div><button className="icon-button dialog-close" onClick={() => setSelectedPlan(null)} disabled={signupBusy} aria-label="Cerrar"><X size={19} /></button></header>
          <form className="resource-form" onSubmit={submitMembershipRequest}>
            <div className="field-grid">
              <label className="field-label"><span>Nombre *</span><input className="control" required maxLength="100" autoComplete="given-name" value={signupValues.first_name} onChange={(event) => setSignupValues({ ...signupValues, first_name: event.target.value })} /></label>
              <label className="field-label"><span>Apellido *</span><input className="control" required maxLength="100" autoComplete="family-name" value={signupValues.last_name} onChange={(event) => setSignupValues({ ...signupValues, last_name: event.target.value })} /></label>
              <label className="field-label"><span>Usuario *</span><input className="control" required maxLength="150" autoComplete="username" value={signupValues.username} onChange={(event) => setSignupValues({ ...signupValues, username: event.target.value })} /></label>
              <label className="field-label"><span>Correo *</span><input className="control" type="email" required autoComplete="email" value={signupValues.email} onChange={(event) => setSignupValues({ ...signupValues, email: event.target.value })} /></label>
              <label className="field-label"><span>Contraseña *</span><input className="control" type="password" required minLength="8" autoComplete="new-password" value={signupValues.password} onChange={(event) => setSignupValues({ ...signupValues, password: event.target.value })} /></label>
              <label className="field-label"><span>Teléfono</span><input className="control" type="tel" autoComplete="tel" value={signupValues.phone} onChange={(event) => setSignupValues({ ...signupValues, phone: event.target.value })} /></label>
              <label className="field-label field-wide"><span>Comprobante de transferencia *</span><input className="control" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setSignupValues({ ...signupValues, proof: event.target.files?.[0] || null })} /><small>PDF o imagen, máximo 5 MB. Se almacenará de forma privada.</small></label>
            </div>
            {signupError && <div className="notice notice-error" role="alert">{signupError}</div>}
            <footer className="dialog-actions"><button type="button" className="button button-secondary" disabled={signupBusy} onClick={() => setSelectedPlan(null)}>Cancelar</button><button className="button primary-btn" disabled={signupBusy}>{signupBusy ? 'Enviando...' : <><Upload size={16} /> Enviar solicitud</>}</button></footer>
          </form>
        </section>
      </div>}
    </main>
  );
}
