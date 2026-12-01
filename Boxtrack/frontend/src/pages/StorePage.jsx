import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, ArrowRight, Check, CheckCircle2, Download, FileCheck2, Minus, Package,
  Pencil, Plus, RotateCcw, ShoppingBag, ShoppingCart, Trash2, Upload, X, XCircle
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api, getErrorMessage, readCollection } from '../services/api';

const categories = [
  ['GLOVES', 'Guantes'], ['WRAPS', 'Vendas'], ['HEADGEAR', 'Cabezal'], ['MOUTHGUARD', 'Bucal'],
  ['BOOTS', 'Botas'], ['CLOTHING', 'Vestimenta'], ['PROTECTIVE', 'Protección'], ['SUPPLEMENTS', 'Complementos'], ['OTHER', 'Otros']
];
const categoryMarks = {
  GLOVES: 'GLV', WRAPS: 'WRP', HEADGEAR: 'HDG', MOUTHGUARD: 'MTH',
  BOOTS: 'BTS', CLOTHING: 'CLB', PROTECTIVE: 'PRT', SUPPLEMENTS: 'SPT', OTHER: 'GEAR',
};
const orderStatus = { PENDING: 'Pendiente', PAID: 'Pagado', READY: 'Listo para retirar', COMPLETED: 'Retirado', CANCELLED: 'Cancelado' };
const priceFormat = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

function ProductArtwork({ product, isAdmin, onEdit }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [product.image_url]);
  return <div className="product-image">
    {product.image_url && !imageFailed
      ? <img src={product.image_url} alt={product.name} loading="lazy" onError={() => setImageFailed(true)} />
      : <div className={`product-placeholder product-placeholder-${product.category.toLowerCase()}`} role="img" aria-label={`Imagen ilustrativa de ${product.name}`}>
        <span className="product-placeholder-brand">BOXTRACK <i>FIGHT GEAR</i></span>
        <span className="product-placeholder-mark"><Package size={30} /><b>{categoryMarks[product.category] || 'GEAR'}</b></span>
        <strong>{product.name}</strong>
        <small>{categories.find(([key]) => key === product.category)?.[1] || 'Equipamiento'}</small>
      </div>}
    {isAdmin && <button className="product-edit" onClick={onEdit} aria-label={`Editar ${product.name}`}><Pencil size={15} /></button>}
  </div>;
}

function ProductDialog({ product, onClose, onSave, busy, error }) {
  const [values, setValues] = useState({ name: '', description: '', category: 'GLOVES', sku: '', price: '', stock: 0, image_url: '', is_active: true, ...product });
  const [imageFailed, setImageFailed] = useState(false);
  const update = (event) => setValues({ ...values, [event.target.name]: event.target.value });
  return <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="form-dialog" role="dialog" aria-modal="true" aria-labelledby="product-form-title">
    <header className="dialog-heading"><div><p className="eyebrow">INVENTARIO DEL CLUB</p><h2 id="product-form-title">{product?.id ? 'Editar producto' : 'Agregar producto'}</h2></div><button className="icon-button dialog-close" onClick={onClose} aria-label="Cerrar"><X size={19} /></button></header>
    <form className="resource-form" onSubmit={(event) => { event.preventDefault(); onSave(values); }}><div className="field-grid">
      <label className="field-label"><span>Nombre *</span><input className="control" name="name" required value={values.name} onChange={update} /></label>
      <label className="field-label"><span>Categoría</span><select className="control" name="category" value={values.category} onChange={update}>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="field-label"><span>Precio (CLP) *</span><input className="control" type="number" min="1" step="1" name="price" required value={values.price} onChange={update} /></label>
      <label className="field-label"><span>Stock *</span><input className="control" type="number" min="0" step="1" name="stock" required value={values.stock} onChange={update} /></label>
      <label className="field-label"><span>SKU</span><input className="control" name="sku" value={values.sku} onChange={update} /></label>
      <label className="field-label"><span>URL de imagen</span><input className="control" type="text" name="image_url" value={values.image_url} onChange={(event) => { setImageFailed(false); update(event); }} placeholder="https://... o /product-artwork.svg" /><small>Usa un enlace público directo o el logo de tienda incluido.</small></label>
      {values.image_url && <div className="product-form-image-preview">{imageFailed ? <span>No se pudo cargar esta imagen. Comprueba que el enlace sea público y directo.</span> : <img src={values.image_url} alt={`Vista previa de ${values.name || 'producto'}`} onError={() => setImageFailed(true)} />}</div>}
      <label className="field-label field-wide"><span>Descripción</span><textarea className="control" name="description" rows="3" value={values.description} onChange={update} /></label>
      <label className="checkbox-control"><input type="checkbox" checked={Boolean(values.is_active)} onChange={(event) => setValues({ ...values, is_active: event.target.checked })} /><span>Disponible para venta</span></label>
    </div>{error && <div className="notice notice-error">{error}</div>}<footer className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button><button className="button primary-btn" disabled={busy}>{busy ? 'Guardando...' : 'Guardar producto'}</button></footer></form>
  </section></div>;
}

function TransferInstructionsDialog({ value, onClose, onSave, busy, error }) {
  const [instructions, setInstructions] = useState(value);
  return <div className="modal-scrim"><section className="form-dialog" role="dialog" aria-modal="true" aria-labelledby="transfer-settings-title">
    <header className="dialog-heading"><div><p className="eyebrow">PAGO POR TRANSFERENCIA</p><h2 id="transfer-settings-title">Datos bancarios del gimnasio</h2></div><button className="icon-button dialog-close" onClick={onClose} aria-label="Cerrar"><X size={19} /></button></header>
    <form className="resource-form" onSubmit={(event) => { event.preventDefault(); onSave(instructions); }}><label className="field-label"><span>Instrucciones para el comprador</span><textarea className="control" rows="6" maxLength="2000" required value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder={'Banco\nTipo y número de cuenta\nTitular y RUT\nCorreo para enviar comprobante'} /></label>{error && <div className="notice notice-error">{error}</div>}<footer className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button><button className="button primary-btn" disabled={busy}>{busy ? 'Guardando...' : 'Guardar datos'}</button></footer></form>
  </section></div>;
}

function PlanPurchaseDialog({ plan, onClose, onSubmit, busy, error, bankTransferAvailable, bankTransferInstructions, webpayAvailable, webpayMode }) {
  const [proof, setProof] = useState(null);
  const [fileError, setFileError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(bankTransferAvailable ? 'BANK_TRANSFER' : 'WEBPAY');
  const submit = (event) => {
    event.preventDefault();
    if (paymentMethod === 'BANK_TRANSFER' && !proof) {
      setFileError('Adjunta el comprobante de transferencia para continuar.');
      return;
    }
    if (proof && proof.size > 5 * 1024 * 1024) {
      setFileError('El comprobante no puede superar los 5 MB.');
      return;
    }
    onSubmit(plan, paymentMethod, proof);
  };
  return <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="form-dialog" role="dialog" aria-modal="true" aria-labelledby="plan-purchase-title">
      <header className="dialog-heading"><div><p className="eyebrow">SOLICITUD DE PLAN</p><h2 id="plan-purchase-title">{plan.name}</h2><p className="page-description">{priceFormat.format(plan.price)} · {plan.duration} · {plan.classes_per_week == null ? 'Clases ilimitadas' : `${plan.classes_per_week} por semana`}</p></div><button className="icon-button dialog-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button></header>
      <form className="resource-form" onSubmit={submit}>
        <label className="field-label"><span>Método de pago</span><select className="control" value={paymentMethod} onChange={(event) => { setPaymentMethod(event.target.value); setFileError(''); }}><option value="BANK_TRANSFER" disabled={!bankTransferAvailable}>Transferencia bancaria{bankTransferAvailable ? '' : ' (no configurada)'}</option><option value="WEBPAY" disabled={!webpayAvailable}>{webpayMode === 'integration' ? 'Webpay Plus (pruebas)' : 'Webpay Plus'}{webpayAvailable ? '' : ' (no configurado)'}</option></select></label>
        {paymentMethod === 'BANK_TRANSFER'
          ? <><div className="bank-transfer-details"><strong>Datos para transferir</strong><p>{bankTransferInstructions}</p></div><p className="checkout-note">Adjunta el comprobante. El gimnasio revisará el pago y aprobará la solicitud antes de activar el plan.</p><label className="field-label"><span>Comprobante de transferencia *</span><input className="control" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => { setFileError(''); setProof(event.target.files?.[0] || null); }} /><small>PDF o imagen, máximo 5 MB.</small></label></>
          : <p className="checkout-note">{webpayMode === 'integration' ? 'Se abrirá el checkout seguro de Transbank en ambiente de integración; las transacciones de prueba no realizan cobros reales.' : 'Se abrirá el checkout seguro de Transbank para completar el pago. El gimnasio deberá aprobar tu plan después de confirmar el pago.'}</p>}
        {(fileError || error) && <div className="notice notice-error" role="alert">{fileError || error}</div>}
        <footer className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="button primary-btn" disabled={busy || (!bankTransferAvailable && !webpayAvailable)}>{busy ? 'Procesando...' : paymentMethod === 'WEBPAY' ? 'Ir a Webpay Plus' : <><Upload size={16} /> Pagar y enviar comprobante</>}</button></footer>
      </form>
    </section>
  </div>;
}

function submitWebpayCheckout(checkout) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = checkout.checkout_url;
  const token = document.createElement('input');
  token.type = 'hidden';
  token.name = 'token_ws';
  token.value = checkout.checkout_token;
  form.appendChild(token);
  document.body.appendChild(form);
  form.submit();
}

function WebpayOutcomeScreen({ payment, onNavigate }) {
  const membershipPurchase = payment.kind === 'membership';
  const outcomes = {
    verifying: {
      icon: AlertCircle,
      eyebrow: 'VALIDANDO LA OPERACIÓN',
      title: 'Verificando tu pago',
      description: 'Estamos comprobando el resultado con el registro de tu cuenta antes de mostrar el estado final.',
      status: 'Verificando',
    },
    success: {
      icon: CheckCircle2,
      eyebrow: 'PAGO CONFIRMADO POR TRANSBANK',
      title: membershipPurchase ? 'Pago realizado' : 'Compra realizada',
      description: membershipPurchase
        ? 'Tu pago fue confirmado. El gimnasio debe aprobar la solicitud antes de activar tu plan.'
        : 'Tu pago fue confirmado y el pedido quedó registrado en tu historial.',
      status: 'Aprobado',
    },
    rejected: {
      icon: XCircle,
      eyebrow: 'TRANSACCIÓN NO APROBADA',
      title: 'Pago rechazado',
      description: membershipPurchase
        ? 'Transbank no autorizó el pago del plan. No se confirmó el cobro; puedes intentarlo nuevamente.'
        : 'Transbank no autorizó el pago. No se confirmó el cobro y puedes volver al carrito para intentarlo otra vez.',
      status: 'Rechazado',
    },
    cancelled: {
      icon: RotateCcw,
      eyebrow: 'PAGO INTERRUMPIDO',
      title: 'Pago cancelado',
      description: 'Saliste del portal de Transbank antes de completar el pago. Puedes retomarlo cuando quieras.',
      status: 'Cancelado',
    },
    error: {
      icon: AlertCircle,
      eyebrow: 'ESTADO PENDIENTE DE REVISIÓN',
      title: 'No pudimos confirmar el pago',
      description: 'Transbank no devolvió una confirmación válida. Revisa el estado de la operación antes de volver a pagar.',
      status: 'No confirmado',
    },
  };
  const outcome = outcomes[payment.result] || outcomes.error;
  const OutcomeIcon = outcome.icon;
  const detail = payment.detail;
  const amount = membershipPurchase
    ? detail?.price_at_signup
    : detail?.total;

  return <section className="page-stack webpay-outcome">
    <header className={`webpay-outcome-hero is-${payment.result}`}>
      <div className="webpay-outcome-copy">
        <p className="eyebrow">{outcome.eyebrow}</p>
        <h1>{outcome.title}</h1>
        <p>{payment.message || outcome.description}</p>
      </div>
      <span className="webpay-outcome-symbol" aria-hidden="true"><OutcomeIcon size={54} strokeWidth={1.6} /></span>
    </header>

    <section className="surface-panel webpay-outcome-card" aria-labelledby="webpay-detail-title">
      <header className="webpay-outcome-card-heading">
        <div><p className="eyebrow">RESUMEN DE LA OPERACIÓN</p><h2 id="webpay-detail-title">Detalle del pago</h2></div>
        <span className={`webpay-outcome-status is-${payment.result}`}>{outcome.status}</span>
      </header>
      <dl className="webpay-outcome-details">
        <div><dt>Referencia</dt><dd>{payment.paymentId ? `#${payment.paymentId}` : 'No disponible'}</dd></div>
        <div><dt>{membershipPurchase ? 'Plan' : 'Pedido'}</dt><dd>{membershipPurchase ? detail?.plan_name || 'Plan del gimnasio' : detail ? `Pedido #${detail.id}` : 'Compra de tienda'}</dd></div>
        <div><dt>Monto</dt><dd>{amount == null ? '—' : priceFormat.format(amount)}</dd></div>
      </dl>
      {payment.result === 'verifying' && <p className="webpay-verification-note"><span className="webpay-spinner" /> Consultando el estado registrado en BoxTrack…</p>}
      <div className="webpay-outcome-actions">
        {payment.result !== 'verifying' && <>
          {membershipPurchase
            ? <button className="button primary-btn" onClick={() => onNavigate('plans')}>Ver mis planes <ArrowRight size={16} /></button>
            : payment.result === 'success'
              ? <button className="button primary-btn" onClick={() => onNavigate('orders')}>Ver mis pedidos <ArrowRight size={16} /></button>
              : <button className="button primary-btn" onClick={() => onNavigate('cart')}>Volver al carrito <RotateCcw size={16} /></button>}
          <button className="button button-secondary" onClick={() => onNavigate('catalog')}>
            {membershipPurchase ? 'Seguir en la tienda' : payment.result === 'success' ? 'Seguir comprando' : 'Volver al catálogo'}
          </button>
        </>}
      </div>
      <p className="webpay-outcome-footnote">BOXTRACK nunca almacena los datos de tu tarjeta. El pago se procesa de forma segura en Transbank.</p>
    </section>
  </section>;
}

function postToWebpay(url, token) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  const tokenInput = document.createElement('input');
  tokenInput.type = 'hidden';
  tokenInput.name = 'token_ws';
  tokenInput.value = token;
  form.appendChild(tokenInput);
  document.body.appendChild(form);
  form.submit();
}

export function StorePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const isAthlete = user?.role === 'ATHLETE';
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [webpayAvailable, setWebpayAvailable] = useState(false);
  const [webpayMode, setWebpayMode] = useState('');
  const [bankTransferInstructions, setBankTransferInstructions] = useState('');
  const [plans, setPlans] = useState([]);
  const [membership, setMembership] = useState(null);
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem('boxtrack.cart') || '[]'); } catch { return []; }
  });
  const [category, setCategory] = useState('ALL');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('catalog');
  const [productEditor, setProductEditor] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [transferEditorOpen, setTransferEditorOpen] = useState(false);
  const [proofFiles, setProofFiles] = useState({});
  const [busyProofOrder, setBusyProofOrder] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('RESERVE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentResult, setPaymentResult] = useState(null);

  const load = async () => {
    setError('');
    try {
      const [productRows, orderRows, checkoutConfig, planRows, membershipRow] = await Promise.all([
        readCollection('/store/products/'),
        readCollection('/store/orders/'),
        api.get('/store/checkout-config/').then((response) => response.data),
        isAthlete ? readCollection('/clubs/plans/') : Promise.resolve([]),
        isAthlete ? api.get('/clubs/memberships/mine/').then((response) => response.data) : Promise.resolve(null)
      ]);
      setProducts(productRows);
      setOrders(orderRows);
      setPlans(planRows);
      setMembership(membershipRow);
      setWebpayAvailable(checkoutConfig.webpay_available);
      setWebpayMode(checkoutConfig.webpay_mode || '');
      setBankTransferInstructions(checkoutConfig.bank_transfer_instructions || '');
      if (!checkoutConfig.webpay_available && paymentMethod === 'WEBPAY') setPaymentMethod('RESERVE');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reportedResult = params.get('webpay_result');
    if (!reportedResult) {
      load();
      return undefined;
    }

    let active = true;
    const kind = params.get('webpay_kind') === 'membership' ? 'membership' : 'order';
    const paymentId = params.get('payment_id') || '';
    const knownResults = ['success', 'rejected', 'cancelled', 'error'];
    const requestedResult = knownResults.includes(reportedResult) ? reportedResult : 'error';
    setTab(kind === 'membership' ? 'plans' : 'orders');
    setPaymentResult({ result: 'verifying', kind, paymentId });
    const clearPaymentReturnUrl = () => {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    };

    load();
    const verifyPayment = async () => {
      if (!/^\d+$/.test(paymentId)) {
        setPaymentResult({
          result: 'error',
          kind,
          paymentId,
          message: 'La referencia de pago no es válida. Revisa tus pedidos o planes antes de volver a pagar.',
        });
        clearPaymentReturnUrl();
        return;
      }

      let timeoutId;
      try {
        const request = kind === 'membership'
          ? api.get('/clubs/memberships/mine/', { timeout: 10000 })
          : api.get(`/store/orders/${paymentId}/`, { timeout: 10000 });
        const { data } = await Promise.race([
          request,
          new Promise((resolve, reject) => {
            timeoutId = window.setTimeout(() => reject(new Error('Webpay verification timed out.')), 10000);
          }),
        ]);
        if (!active) return;

        const membershipDetails = [data, data?.next_membership]
          .find((entry) => kind === 'membership' && entry && String(entry.id) === paymentId);
        const detail = kind === 'membership'
          ? membershipDetails
          : { ...data, id: paymentId };
        const isPaid = kind === 'membership'
          ? detail?.payment_method === 'WEBPAY' && detail?.payment_status === 'PAID'
          : detail?.payment_method === 'WEBPAY' && detail?.status === 'PAID';
        const isRejected = kind === 'membership'
          ? detail?.payment_method === 'WEBPAY' && detail?.payment_status === 'REJECTED'
          : detail?.payment_method === 'WEBPAY' && detail?.status === 'CANCELLED';
        const hasFinalStatus = isPaid || isRejected;
        const result = !detail || !hasFinalStatus
          ? 'error'
          : isPaid
            ? 'success'
            : ['rejected', 'cancelled'].includes(requestedResult)
              ? requestedResult
              : 'error';

        if (kind === 'membership') setMembership(data);
        if (isPaid && kind === 'order') setCart([]);
        setPaymentResult({
          result,
          kind,
          paymentId,
          detail,
          message: !detail
            ? 'No encontramos la operación en tu cuenta. Revisa tus pedidos o planes antes de volver a pagar.'
            : !hasFinalStatus
              ? requestedResult === 'success'
                ? 'El retorno indicó aprobación, pero la operación todavía no figura pagada en tu cuenta. No vuelvas a pagar hasta revisar su estado.'
                : 'La operación todavía no tiene un resultado final en tu cuenta. Revisa el estado antes de volver a pagar.'
              : '',
        });
        clearPaymentReturnUrl();
      } catch {
        if (active) {
          setPaymentResult({
            result: 'error',
            kind,
            paymentId,
            message: 'No pudimos verificar el pago en este momento. Revisa tus pedidos o planes antes de volver a pagar.',
          });
              clearPaymentReturnUrl();
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    };
    verifyPayment();

    return () => { active = false; };
  }, []);
  useEffect(() => { localStorage.setItem('boxtrack.cart', JSON.stringify(cart)); }, [cart]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('webpay_result');
    const orderId = params.get('order');
    if (result === 'complete' && orderId && /^\d+$/.test(orderId)) {
      setTab('orders');
      api.get(`/store/orders/${orderId}/`)
        .then(async ({ data }) => {
          setWebpayResultOrder(data);
          await load();
        })
        .catch((requestError) => setError(getErrorMessage(requestError)));
    } else if (result === 'error') {
      setNotice('Webpay no pudo confirmar el resultado. Revisa tus pedidos antes de intentar nuevamente.');
    }
    if (result) window.history.replaceState({}, '', window.location.pathname);
  }, []);

  const visibleProducts = useMemo(() => products.filter((product) =>
    (category === 'ALL' || product.category === category) &&
    `${product.name} ${product.description} ${product.sku}`.toLowerCase().includes(query.toLowerCase())
  ), [products, category, query]);
  const cartCount = cart.reduce((count, item) => count + item.quantity, 0);
  const cartTotal = cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);

  const saveProduct = async (values) => {
    setBusy(true);
    setError('');
    const payload = { ...values, stock: Number(values.stock), price: Number(values.price) };
    try {
      if (productEditor?.id) await api.patch(`/store/products/${productEditor.id}/`, payload);
      else await api.post('/store/products/', payload);
      setProductEditor(null);
      await load();
      setNotice('Inventario actualizado.');
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusy(false); }
  };

  const saveTransferInstructions = async (instructions) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch('/store/checkout-config/', { bank_transfer_instructions: instructions });
      setBankTransferInstructions(data.bank_transfer_instructions);
      setTransferEditorOpen(false);
      setNotice('Datos de transferencia actualizados.');
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusy(false); }
  };

  const addToCart = (product) => {
    const existing = cart.find((item) => item.id === product.id);
    if (existing && existing.quantity >= product.stock) {
      setNotice(`No quedan más unidades de ${product.name} disponibles.`);
      return;
    }
    setNotice(`${product.name} se agregó al carrito.`);
    setCart(existing
      ? cart.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
      : [...cart, { id: product.id, name: product.name, price: product.price, stock: product.stock, quantity: 1 }]);
  };

  const requestPlan = async (plan, method, proof) => {
    setBusy(true);
    setError('');
    const formData = new FormData();
    formData.append('plan', plan.id);
    formData.append('payment_method', method);
    if (proof) formData.append('proof', proof);
    try {
      const { data } = await api.post('/clubs/memberships/request/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setSelectedPlan(null);
      if (method === 'WEBPAY') {
        submitWebpayCheckout(data);
      } else {
        await load();
        setNotice(data.detail);
        setTab('plans');
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const payPendingMembership = async () => {
    if (!pendingMembership) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/clubs/memberships/${pendingMembership.id}/webpay/checkout/`);
      submitWebpayCheckout(data);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const resumeOrderPayment = async (order) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/store/orders/${order.id}/webpay/checkout/`);
      submitWebpayCheckout(data);
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusy(false); }
  };

  const cancelMembership = async (cancel) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/clubs/memberships/cancel/', { cancel });
      await load();
      setNotice(cancel
        ? `Tu plan seguirá vigente hasta el ${new Date(`${data.expires_on}T12:00:00`).toLocaleDateString('es-CL')}.`
        : 'Se revirtió la cancelación de tu plan.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const changeQuantity = (productId, delta) => setCart((current) => current.flatMap((item) => {
    if (item.id !== productId) return [item];
    const quantity = item.quantity + delta;
    return quantity <= 0 ? [] : [{ ...item, quantity: Math.min(quantity, item.stock) }];
  }));

  const checkout = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/store/orders/', {
        payment_method: paymentMethod,
        items: cart.map((item) => ({ product: item.id, quantity: item.quantity }))
      });
      if (paymentMethod === 'WEBPAY') {
        submitWebpayCheckout(data);
        return;
      }
      setCart([]);
      await load();
      setTab('orders');
      if (paymentMethod === 'RESERVE') setNotice('Productos reservados para retiro en el gimnasio.');
      else setNotice('Pedido registrado. El gimnasio confirmará la transferencia antes del retiro.');
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusy(false); }
  };

  const updateOrder = async (order, nextStatus) => {
    try {
      await api.patch(`/store/orders/${order.id}/`, { status: nextStatus });
      await load();
      setNotice(`Pedido #${order.id}: ${orderStatus[nextStatus].toLowerCase()}.`);
    } catch (requestError) { setError(getErrorMessage(requestError)); }
  };

  const uploadProof = async (order) => {
    const proof = proofFiles[order.id];
    if (!proof) {
      setError('Selecciona primero la imagen o PDF del comprobante.');
      return;
    }
    setBusyProofOrder(order.id);
    setError('');
    const formData = new FormData();
    formData.append('proof', proof);
    try {
      await api.post(`/store/orders/${order.id}/proof/`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setProofFiles((current) => ({ ...current, [order.id]: null }));
      await load();
      setNotice('Comprobante enviado. Tu solicitud está en revisión; te avisaremos cuando el gimnasio responda.');
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusyProofOrder(null); }
  };

  const downloadProof = async (order) => {
    try {
      const { data } = await api.get(`/store/orders/${order.id}/proof/file/`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = order.payment_proof_file_name || `comprobante-pedido-${order.id}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) { setError(getErrorMessage(requestError)); }
  };

  const reviewProof = async (order, decision) => {
    let note = '';
    if (decision === 'REJECT') {
      note = window.prompt('Indica brevemente por qué se rechaza el comprobante:') || '';
      if (!note.trim()) return;
    }
    setBusyProofOrder(order.id);
    setError('');
    try {
      await api.post(`/store/orders/${order.id}/proof/review/`, { decision, note });
      await load();
      setNotice(decision === 'APPROVE' ? `Pago del pedido #${order.id} aprobado. Se notificó al deportista.` : `Comprobante del pedido #${order.id} rechazado. Se notificó al deportista.`);
    } catch (requestError) { setError(getErrorMessage(requestError)); }
    finally { setBusyProofOrder(null); }
  };

  const visibleOrders = tab === 'proofs'
    ? orders.filter((order) => order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'SUBMITTED')
    : orders;
  const pendingProofCount = orders.filter((order) => order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'SUBMITTED').length;
  const currentMembership = membership?.status === 'ACTIVE' ? membership : null;
  const nextMembership = membership?.next_membership
    || (['PENDING', 'SCHEDULED'].includes(membership?.status) ? membership : null);
  const pendingMembership = nextMembership?.status === 'PENDING' ? nextMembership : null;
  const bankTransferAvailable = Boolean(bankTransferInstructions.trim());
  const continueFromPaymentResult = (nextTab) => {
    setPaymentResult(null);
    setError('');
    setNotice('');
    setTab(nextTab);
  };

  if (paymentResult) {
    return <WebpayOutcomeScreen payment={paymentResult} onNavigate={continueFromPaymentResult} />;
  }

  return <section className="page-stack">
    <header className="page-heading"><div><p className="eyebrow">EQUIPAMIENTO Y COMPLEMENTOS</p><h1>Tienda del gimnasio</h1><p className="page-description">Productos, stock y pedidos de tu club.</p></div>{isAdmin && <div className="heading-actions"><button className="button button-secondary" onClick={() => setTransferEditorOpen(true)}>Datos de transferencia</button><button className="button primary-btn" onClick={() => setProductEditor({})}><Plus size={16} /> Agregar producto</button></div>}</header>
    <div className="store-tabs"><button className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}><ShoppingBag size={16} /> Catálogo</button><button className={tab === 'cart' ? 'active' : ''} onClick={() => setTab('cart')}><ShoppingCart size={16} /> Carrito <span>{cartCount}</span></button><button className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}><Package size={16} /> Pedidos</button>{isAthlete && <button className={tab === 'plans' ? 'active' : ''} onClick={() => setTab('plans')}><FileCheck2 size={16} /> Planes</button>}{isAdmin && <button className={tab === 'proofs' ? 'active' : ''} onClick={() => setTab('proofs')}><FileCheck2 size={16} /> Comprobantes <span>{pendingProofCount}</span></button>}</div>
    {notice && <div className="notice notice-success" role="status">{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Cerrar aviso"><X size={15} /></button></div>}
    {error && <div className="notice notice-error">{error}</div>}

    {tab === 'catalog' && <>
      <div className="store-filters"><label className="search-field"><span className="sr-only">Buscar productos</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar equipamiento..." /></label><nav className="category-tabs" aria-label="Categorías de productos"><button className={category === 'ALL' ? 'active' : ''} onClick={() => setCategory('ALL')}>Todos</button>{categories.map(([value, label]) => <button key={value} className={category === value ? 'active' : ''} onClick={() => setCategory(value)}>{label}</button>)}</nav></div>
      <div className="store-grid">{visibleProducts.map((product) => <article className="product-card" key={product.id}>
        <ProductArtwork product={product} isAdmin={isAdmin} onEdit={() => setProductEditor(product)} />
        <div className="product-copy"><span className="product-category">{categories.find(([key]) => key === product.category)?.[1] || product.category}</span><h2>{product.name}</h2><p>{product.description || 'Equipamiento disponible en el gimnasio.'}</p><div className="product-buy"><strong>{priceFormat.format(product.price)}</strong><span>{product.stock > 0 ? `${product.stock} disponibles` : 'Agotado'}</span></div><button className="button primary-btn product-add" disabled={product.stock < 1} onClick={() => addToCart(product)}><Plus size={15} /> Añadir al carrito</button></div>
      </article>)}{!visibleProducts.length && <div className="surface-panel empty-state">No encontramos productos con esos filtros.</div>}</div>
    </>}

    {tab === 'cart' && <div className="checkout-layout"><section className="cart-lines surface-panel"><div className="section-heading"><div><p className="eyebrow">TU SELECCIÓN</p><h2>Carrito</h2></div></div>{cart.length ? cart.map((item) => <div className="cart-line" key={item.id}><div className="cart-product-mark"><Package size={18} /></div><div className="cart-product-name"><strong>{item.name}</strong><span>{priceFormat.format(item.price)} c/u</span></div><div className="quantity-stepper"><button onClick={() => changeQuantity(item.id, -1)} aria-label="Quitar una unidad"><Minus size={14} /></button><span>{item.quantity}</span><button onClick={() => changeQuantity(item.id, 1)} disabled={item.quantity >= item.stock} aria-label="Agregar una unidad"><Plus size={14} /></button></div><strong className="cart-subtotal">{priceFormat.format(Number(item.price) * item.quantity)}</strong><button className="icon-button delete-action" onClick={() => setCart((current) => current.filter((product) => product.id !== item.id))} aria-label={`Quitar ${item.name}`}><Trash2 size={16} /></button></div>) : <div className="empty-state">Tu carrito está vacío. Agrega productos del catálogo.</div>}</section>
      <aside className="checkout-panel surface-panel"><p className="eyebrow">RESERVA Y PAGO</p><h2>Resumen del pedido</h2><label className="field-label"><span>Elige cómo continuar</span><select className="control" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="RESERVE">Reservar para retirar y pagar en el gimnasio</option><option value="BANK_TRANSFER" disabled={!bankTransferInstructions.trim()}>Transferencia bancaria{bankTransferInstructions.trim() ? '' : ' (no configurada)'}</option><option value="WEBPAY" disabled={!webpayAvailable}>{webpayMode === 'integration' ? 'Webpay Plus (pruebas)' : 'Webpay Plus'}{webpayAvailable ? '' : ' (no configurado)'}</option></select></label>{paymentMethod === 'BANK_TRANSFER' && <div className="bank-transfer-details"><strong>Datos para transferir</strong><p>{bankTransferInstructions}</p><small>El pedido queda reservado hasta que el gimnasio verifique la transferencia.</small></div>}{paymentMethod === 'RESERVE' && <p className="checkout-note payment-setup-note">Apartaremos el stock para que retires y pagues en el gimnasio.</p>}{paymentMethod === 'WEBPAY' && <p className="checkout-note">{webpayMode === 'integration' ? 'Se abrirá el checkout seguro de Transbank en ambiente de integración; las transacciones de prueba no realizan cobros reales.' : 'Se abrirá el checkout seguro de Transbank para completar el pago.'}</p>}<div className="checkout-total"><span>Total</span><strong>{priceFormat.format(cartTotal)}</strong></div><button className="button primary-btn checkout-button" disabled={!cart.length || busy} onClick={checkout}>{busy ? 'Procesando...' : paymentMethod === 'WEBPAY' ? 'Continuar a Webpay Plus' : paymentMethod === 'BANK_TRANSFER' ? 'Confirmar transferencia' : 'Reservar productos'}</button><p className="checkout-note">Pedidos con retiro en el gimnasio.</p></aside>
    </div>}

    {tab === 'plans' && isAthlete && <section className="store-plan-section">
      <header className="section-heading"><div><p className="eyebrow">ENTRENAMIENTO</p><h2>Planes del gimnasio</h2><p>Compra y renueva tu plan con transferencia o Webpay Plus.</p></div></header>
      {currentMembership && <div className="member-plan-summary"><div><p className="eyebrow">TU PLAN ACTIVO</p><h2>{currentMembership.plan_name}</h2><p>{currentMembership.plan_duration} · {currentMembership.classes_per_week == null ? 'Clases ilimitadas' : `${currentMembership.classes_per_week} clases por semana`}</p><p className="member-plan-state">{currentMembership.cancel_at_period_end ? 'Cancelación programada al final del período.' : 'Tu plan se mantiene activo hasta su vencimiento.'}</p></div><div className="member-plan-expiry"><span>Vence el</span><strong>{currentMembership.expires_on ? new Date(`${currentMembership.expires_on}T12:00:00`).toLocaleDateString('es-CL') : 'Por definir'}</strong><button className={`button ${currentMembership.cancel_at_period_end ? 'button-secondary' : 'button-danger'}`} disabled={busy} onClick={() => cancelMembership(!currentMembership.cancel_at_period_end)}>{currentMembership.cancel_at_period_end ? 'Reactivar plan' : 'Cancelar al vencimiento'}</button></div></div>}
      {pendingMembership && <div className="notice notice-success membership-state-notice" role="status"><span>{pendingMembership.payment_method === 'WEBPAY' && pendingMembership.payment_status === 'PAID' ? <>Pago de <strong>{pendingMembership.plan_name}</strong> confirmado; falta la aprobación del gimnasio.</> : pendingMembership.payment_method === 'WEBPAY' && pendingMembership.payment_status === 'REJECTED' ? <>Transbank rechazó el pago de <strong>{pendingMembership.plan_name}</strong>. Puedes volver a intentarlo.</> : <>Tu solicitud para <strong>{pendingMembership.plan_name}</strong> está en revisión.</>}</span>{pendingMembership.payment_method === 'WEBPAY' && pendingMembership.payment_status !== 'PAID' && <button className="button button-secondary" disabled={busy || !webpayAvailable} onClick={payPendingMembership}>Pagar con Webpay Plus</button>}</div>}
      {nextMembership?.status === 'SCHEDULED' && <div className="notice notice-success membership-state-notice" role="status">Tu renovación de <strong>{nextMembership.plan_name}</strong> comenzará el {new Date(`${nextMembership.starts_on}T12:00:00`).toLocaleDateString('es-CL')}.</div>}
      {!plans.length ? <div className="surface-panel empty-state">Tu gimnasio aún no tiene planes publicados.</div> : <div className="store-plan-grid">{plans.map((plan) => {
        const unavailable = !bankTransferAvailable && !webpayAvailable;
        const disabled = Boolean(pendingMembership || nextMembership?.status === 'SCHEDULED' || unavailable);
        const actionLabel = pendingMembership ? 'Solicitud en revisión' : nextMembership?.status === 'SCHEDULED' ? 'Renovación programada' : unavailable ? 'Pago no configurado' : currentMembership ? 'Renovar este plan' : 'Solicitar este plan';
        return <article className="store-plan-card" key={plan.id}><span className="status-tag">{plan.duration}</span><h3>{plan.name}</h3>{plan.is_premium && <small className="plan-premium-tag">PLAN PREMIUM</small>}<p>{plan.description || 'Acceso a entrenamientos del gimnasio.'}</p><strong>{priceFormat.format(plan.price)}</strong><small>{plan.classes_per_week == null ? 'Clases ilimitadas por semana' : `${plan.classes_per_week} clases por semana`}</small><button className="button primary-btn" disabled={disabled} onClick={() => { setError(''); setSelectedPlan(plan); }}>{actionLabel}</button></article>;
      })}</div>}
      {!bankTransferAvailable && !webpayAvailable && plans.length > 0 && <p className="notice notice-error">El gimnasio no tiene transferencia configurada y Webpay Plus no está configurado. Contacta al administrador.</p>}
    </section>}

    {(tab === 'orders' || tab === 'proofs') && <div className="order-list">{visibleOrders.length ? visibleOrders.map((order) => <article className="order-card surface-panel" key={order.id}><header><div><p className="eyebrow">PEDIDO #{order.id} · {new Date(order.created_at).toLocaleDateString('es-CL')}</p><h2>{isAdmin ? order.buyer_name : 'Tu pedido'}</h2></div><span className={`order-status order-${order.status.toLowerCase()}`}>{order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'SUBMITTED' ? 'Comprobante en revisión' : order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'REJECTED' ? 'Comprobante rechazado' : order.status === 'PENDING' && order.payment_method === 'RESERVE' ? 'Reservado para retiro' : orderStatus[order.status]}</span></header><div className="order-items">{order.items.map((item) => <div key={item.id}><span>{item.quantity} × {item.product_name}</span><span>{priceFormat.format(item.subtotal)}</span></div>)}</div><footer><div><small>{order.payment_method === 'WEBPAY' ? 'Webpay Plus' : order.payment_method === 'BANK_TRANSFER' ? 'Transferencia bancaria' : order.payment_method === 'RESERVE' ? 'Reserva para retiro' : 'Método de pago anterior'}</small><strong>{priceFormat.format(order.total)}</strong></div>{isAdmin && order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'SUBMITTED' && <div className="proof-review-actions"><button className="button button-secondary" onClick={() => downloadProof(order)}><Download size={15} /> Ver comprobante</button><button className="button button-secondary" disabled={busyProofOrder === order.id} onClick={() => reviewProof(order, 'REJECT')}>Rechazar</button><button className="button primary-btn" disabled={busyProofOrder === order.id} onClick={() => reviewProof(order, 'APPROVE')}><Check size={15} /> Aprobar pago</button></div>}{order.user === user?.id && order.payment_method === 'BANK_TRANSFER' && order.status === 'PENDING' && order.proof_status !== 'SUBMITTED' && <div className="proof-upload-row"><div className="proof-upload-input"><Upload size={15} /><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" aria-label="Seleccionar comprobante de transferencia" onChange={(event) => setProofFiles((current) => ({ ...current, [order.id]: event.target.files?.[0] || null }))} /><span>{proofFiles[order.id]?.name || (order.proof_status === 'REJECTED' ? 'Adjunta otro comprobante' : 'Adjuntar comprobante')}</span></div><button className="button primary-btn" disabled={!proofFiles[order.id] || busyProofOrder === order.id} onClick={() => uploadProof(order)}>{busyProofOrder === order.id ? 'Enviando...' : 'Enviar comprobante'}</button></div>}{order.user === user?.id && order.payment_method === 'BANK_TRANSFER' && order.status === 'PENDING' && order.proof_status === 'SUBMITTED' && <p className="proof-pending-note">Comprobante recibido. Tu solicitud está en revisión; recibirás una notificación al resolverse.</p>}{order.proof_status === 'REJECTED' && order.proof_review_note && <p className="notice notice-error proof-rejection-note">Motivo del rechazo: {order.proof_review_note}</p>}{isAdmin && order.payment_method === 'BANK_TRANSFER' && order.proof_status === 'APPROVED' && <span className="proof-approved-note">Comprobante aprobado</span>}{isAdmin && <select className="control order-status-select" value={order.status} onChange={(event) => updateOrder(order, event.target.value)}>{Object.entries(orderStatus).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}{order.user === user?.id && order.payment_method === 'WEBPAY' && order.status === 'PENDING' && <button className="button primary-btn" disabled={busy || !webpayAvailable} onClick={() => resumeOrderPayment(order)}>Completar pago en Webpay Plus</button>}</footer></article>) : <div className="surface-panel empty-state">{tab === 'proofs' ? 'No hay comprobantes pendientes de revisión.' : 'Todavía no hay pedidos.'}</div>}</div>}
    {productEditor && <ProductDialog product={productEditor.id ? productEditor : undefined} onClose={() => setProductEditor(null)} onSave={saveProduct} busy={busy} error={error} />}
    {transferEditorOpen && <TransferInstructionsDialog value={bankTransferInstructions} onClose={() => setTransferEditorOpen(false)} onSave={saveTransferInstructions} busy={busy} error={error} />}
    {selectedPlan && <PlanPurchaseDialog plan={selectedPlan} onClose={() => setSelectedPlan(null)} onSubmit={requestPlan} busy={busy} error={error} bankTransferAvailable={bankTransferAvailable} bankTransferInstructions={bankTransferInstructions} webpayAvailable={webpayAvailable} webpayMode={webpayMode} />}
  </section>;
}