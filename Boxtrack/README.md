# BOXTRACK

Plataforma de gestión y seguimiento deportivo para clubes y academias de boxeo.

## Descripción
BoxTrack centraliza la información de deportistas, entrenadores, entrenamientos, asistencia, evaluaciones, competiciones y alertas de seguimiento, con foco en clubes pequeños y medianos. La solución está diseñada para reemplazar los registros dispersos en WhatsApp, Excel y cuadernos por una plataforma ordenada, segura y con métricas útiles para la planificación deportiva.

## Visión arquitectónica

- Backend: Python + Django + Django REST Framework
- Frontend: React + Vite + JavaScript
- Base de datos: MySQL
- Autenticación: JWT con control de acceso por roles
- Visualización: Recharts + Lucide React
- Estilo: responsive, mobile-first, accesible y preparado para PWA
- Seguridad: aislamiento por club, permisos por rol, validación server-side, rutas protegidas

## Arquitectura propuesta

- Capa frontend: SPA en React para dashboard, gestión, reportes y fichas deportivas.
- Capa backend: API REST con módulos por dominio y servicios de negocio.
- Capa datos: MySQL con modelos relacionales normalizados y migraciones de Django.
- Capa de seguridad: JWT, permisos por rol, middleware de club y validación de acceso.

## Estructura inicial del proyecto

```text
Boxtrack/
├── README.md
├── .env.example
├── .gitignore
├── docs/
│   └── arquitectura-boxtrack.md
├── backend/
│   ├── manage.py
│   ├── requirements.txt
│   ├── boxtrack_api/
│   │   ├── __init__.py
│   │   ├── settings.py
│   │   ├── urls.py
│   │   ├── wsgi.py
│   │   └── asgi.py
│   └── apps/
│       ├── __init__.py
│       ├── accounts/
│       ├── clubs/
│       ├── athletes/
│       ├── trainers/
│       ├── groups/
│       ├── trainings/
│       ├── attendance/
│       ├── evaluations/
│       ├── weight_tracking/
│       ├── competitions/
│       ├── alerts/
│       ├── notifications/
│       ├── dashboard/
│       ├── reports/
│       └── common/
├── frontend/
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── index.css
│       ├── services/
│       ├── components/
│       ├── pages/
│       ├── hooks/
│       └── styles/
└── docs/
```

## Plan de desarrollo por etapas

1. Etapa 1: configuración, base de datos, autenticación y roles.
2. Etapa 2: clubes, usuarios, deportistas y entrenadores.
3. Etapa 3: grupos, entrenamientos, calendario y asistencia.
4. Etapa 4: fichas deportivas, evaluaciones y peso.
5. Etapa 5: análisis, alertas, histórico competitivo y dashboards.
6. Etapa 6: reportes, notificaciones, pruebas y seguridad.
7. Etapa 7: diseño responsive, PWA, documentación y despliegue.

## Modelos clave

- Club
- Usuario
- Rol y permisos
- Deportista
- Entrenador
- Grupo
- Asignación
- Entrenamiento
- Actividad
- Asistencia
- Evaluación deportiva
- Registro de peso
- Combate / competencia
- Alerta
- Notificación
- Objetivo deportivo

## Requisitos

- Python 3.11–3.12 (Django 5.0)
- Node.js 20.19+ o 22.12+ (Vite 8)
- MySQL 8.0+
- VS Code con extensiones de Python y JavaScript

## Instalación rápida

1. Crear entorno virtual de Python.
2. Instalar dependencias del backend.
3. Configurar variables de entorno desde .env.example.
4. Para desarrollo local, SQLite queda habilitado por defecto. Para usar MySQL, configurar sus credenciales y establecer `USE_SQLITE_FALLBACK=False` en `.env`.
5. Ejecutar migraciones.
6. Instalar dependencias del frontend.
7. Ejecutar backend y frontend.

En desarrollo local, DB Browser puede abrir `backend/db.sqlite3`. Ejecuta `python manage.py migrate` desde `backend` para crear o actualizar el esquema; las tablas y columnas de negocio se muestran en español. Las tablas internas de Django conservan sus nombres estándar.

## Tienda del gimnasio

El administrador agrega productos desde **Tienda**, incluyendo precio y stock. Los usuarios autenticados pueden armar un carrito y crear pedidos; el stock se reserva al confirmar, y se libera al cancelar o vencer el checkout Webpay.

Los pedidos y planes pueden pagarse con Webpay Plus: el backend crea la transacción con el SDK oficial de Transbank, redirige al checkout alojado de Transbank y confirma el resultado en el retorno del servidor. En modo `integration` se habilita por defecto la cuenta pública de pruebas de Transbank, que abre su portal de pago de prueba y no genera cargos reales. Para cobrar, configura `TRANSBANK_WEBPAY_ENV=production`, `TRANSBANK_COMMERCE_CODE` y `TRANSBANK_API_KEY` con las credenciales productivas entregadas por Transbank. `WEBPAY_BACKEND_BASE_URL` y `WEBPAY_FRONTEND_RETURN_URL` deben ser URLs HTTPS públicas en producción.

Transferencias y pagos presenciales siguen disponibles como pedidos pendientes para confirmación del gimnasio. El pago Webpay confirmado de un plan debe ser aprobado además por el gimnasio antes de activar la membresía.

Webpay Plus usa el SDK oficial `transbank-sdk`. En `INTEGRATION` utiliza las credenciales de prueba incluidas por Transbank, por lo que no requiere una API key propia; el comprador ingresa su tarjeta directamente en el sitio de Webpay. Prueba aprobación con Visa `4051 8856 0044 6623`, CVV `123`, y rechazo con Mastercard `5186 0595 5959 0568`, CVV `123` (cualquier vencimiento). Para producción, establece `TRANSBANK_ENVIRONMENT=PRODUCTION`, `TRANSBANK_COMMERCE_CODE` y `TRANSBANK_API_KEY_SECRET` en `.env`; nunca publiques la llave secreta. El retorno del navegador confirma la transacción con Transbank antes de actualizar el pedido.

## Plantel competitivo

Los perfiles marcados como competidores aparecen en **Boxeadores competidores**, separados del plantel general. Se les puede asignar un grupo de preparación; las cuentas de deportista solo ven las clases generales y las de su grupo. El récord se calcula automáticamente como victorias-derrotas-empates desde el historial, sin contar sparring.

## Directorio público y planes

La portada pública del frontend muestra los gimnasios que un administrador haya publicado desde **Configuración**. Sus páginas `/gimnasios/<id>` muestran los datos de contacto, horarios de entrenamiento y planes activos. Los visitantes pueden solicitar un plan con comprobante de transferencia, y el deportista puede pagar o renovar desde **Tienda > Planes**. Las transferencias requieren comprobante y aprobación manual; Webpay Plus redirige al checkout seguro de Transbank y requiere credenciales configuradas. La renovación aprobada mientras un plan sigue vigente queda programada para comenzar al día siguiente de su vencimiento. El deportista puede cancelar al fin del período pagado y conserva acceso hasta esa fecha. El ADMIN gestiona los planes desde **Planes del gimnasio** y puede desactivarlos sin eliminarlos.

La API pública de solo lectura está en `GET /api/public/clubs/` y `GET /api/public/clubs/<id>/`. La administración autenticada usa `/api/clubs/plans/` y `/api/clubs/publication/`. Para crear las tablas y columnas, ejecuta `python manage.py migrate` desde `backend`.

El dashboard del club presenta tendencias de asistencia y estados de membresía con filtros de período. El superusuario dispone además de filtros por gimnasio y estado de verificación, comparativas de actividad y distribución de clubes.

Para ejecutar las pruebas desde `backend`, usa `python -m pytest`.

## Nota importante

Esta fase inicial crea la base del proyecto y la arquitectura recomendada para BOXTRACK. La funcionalidad real se desarrollará etapa por etapa, manteniendo una estructura modular y un diseño escalable para que Renato Cielo y Nicolás Merino puedan continuar el proyecto de manera ordenada.
