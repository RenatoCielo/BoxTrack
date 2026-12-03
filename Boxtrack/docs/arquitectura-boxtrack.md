# BOXTRACK — Especificación de requisitos de software y arquitectura

**Versión:** 2.0
**Revisión del código:** 2 de diciembre de 2026
**Estado:** especificación del sistema existente; no sustituye los contratos de la API.

## 1. Propósito y alcance

Este documento describe BOXTRACK según el código, las dependencias, las rutas de interfaz y los modelos disponibles en el repositorio. BOXTRACK es una aplicación web para clubes y academias de boxeo que centraliza la operación del club y el seguimiento de sus deportistas.

El sistema contempla:

- Sitio público con información de clubes publicados, horarios, planes y contenido destacado.
- Administración de clubes, cuentas, personal y membresías.
- Gestión de deportistas, grupos, clases, reservas y asistencia.
- Seguimiento deportivo, historial competitivo y coordinación de combates.
- Alertas, notificaciones, paneles e informes descargables.
- Catálogo, pedidos y pagos para la tienda del club.

La aplicación tiene una interfaz web React y una API REST Django. No se encontró una aplicación móvil nativa ni evidencia de modo sin conexión; la presencia de un manifiesto PWA no acredita por sí sola esas capacidades.

## 2. Usuarios y permisos

| Actor | Responsabilidad y acceso contemplado |
| --- | --- |
| Visitante | Consulta la portada, clubes publicados, agenda pública y planes. Puede iniciar una solicitud pública de membresía. |
| Administrador de club (`ADMIN`) | Administra el club, sus miembros, deportistas, entrenadores, planes, membresías, clases, tienda y configuración, conforme a los permisos de cada operación. |
| Entrenador (`TRAINER`) | Accede a las herramientas deportivas habilitadas para el personal: deportistas asignados, clases, asistencia, seguimiento y combates. Las escrituras permitidas dependen del endpoint. |
| Deportista (`ATHLETE`) | Consulta clases y su información de membresía, realiza reservas y gestiona su perfil, pedidos y notificaciones según las reglas implementadas. |
| Superusuario (`is_superuser`) | Administra la plataforma y accede a vistas globales, incluida la verificación de clubes y los indicadores agregados. |

La interfaz presenta rutas según el rol, pero la autorización efectiva debe hacerse en el backend. Las vistas protegidas usan JWT y permisos DRF; los datos de club se filtran por ámbito y algunas consultas de entrenadores se limitan a deportistas asignados. Los permisos concretos pueden variar por recurso.

## 3. Arquitectura actual

```mermaid
flowchart LR
    U[Visitante o usuario] --> SPA[SPA React 18 + Vite]
    SPA -->|HTTP/JSON, JWT| API[Django 5 + Django REST Framework]
    API --> DB[(SQLite local o MySQL configurable)]
    API --> MEDIA[Archivos locales: medios y comprobantes privados]
    API -->|Transacciones de pago| TP[Transbank Webpay Plus]
```

### 3.1 Frontend

- Aplicación de página única en React 18 y JavaScript, servida/desarrollada con Vite.
- Navegación con React Router; rutas públicas, privadas y restringidas por rol.
- Axios para comunicación HTTP, adjunto del token de acceso y renovación de sesión.
- Recharts para visualizaciones y Lucide React para iconografía.
- Estilos propios en CSS; tema claro/oscuro y preferencias guardadas en el navegador.
- Vistas principales: portada, detalle público del club, inicio de sesión, panel, administración global, deportistas, entrenadores, entrenamientos, combates, notificaciones, tienda, planes, membresías y configuración.

### 3.2 Backend

- Django 5.0 y Django REST Framework (DRF), con aplicaciones organizadas por dominio.
- API REST JSON, paginación DRF de 20 elementos por página y esquema OpenAPI expuesto mediante drf-spectacular.
- Autenticación JWT con SimpleJWT: duración predeterminada de acceso de 60 minutos y refresh de 7 días, configurables por entorno.
- Configuración por variables de entorno con `python-dotenv`; CORS habilitado para los orígenes locales de Vite configurados.
- Zona horaria `America/Santiago`, idioma `es-cl` y soporte de archivos/imágenes mediante Pillow y almacenamiento de archivos.

### 3.3 Persistencia e infraestructura

- **SQLite** es la base seleccionada por defecto para desarrollo local (`USE_SQLITE_FALLBACK=True`).
- **MySQL** puede seleccionarse con `USE_SQLITE_FALLBACK=False`; requiere credenciales y `mysqlclient`. El repositorio no demuestra que MySQL esté desplegado o sea la base activa en producción.
- Django gestiona el esquema mediante migraciones. Los nombres físicos de tablas/columnas de negocio se almacenan en español; los modelos y atributos Python usan principalmente nombres en inglés. Las tablas internas de Django conservan el esquema estándar.
- Los medios de usuario/club se guardan bajo `backend/media`; documentos de verificación y comprobantes usan almacenamiento privado basado en el sistema de archivos local.
- Webpay Plus integra el SDK de Transbank. Transferencia y reserva para retiro son alternativas de pago/gestión; la transferencia requiere revisión del club.

## 4. Tecnologías y dependencias detectadas

| Capa | Tecnología declarada |
| --- | --- |
| Lenguaje backend | Python |
| Framework y API | Django `>=5.0,<5.1`; Django REST Framework `>=3.15.2,<3.16` |
| Autenticación | `djangorestframework-simplejwt >=5.3.1,<5.4` |
| OpenAPI | `drf-spectacular >=0.27.2,<0.28` |
| Configuración / CORS | `python-dotenv >=1.0.1,<2.0`; `django-cors-headers >=4.4.0,<5.0` |
| Base de datos | SQLite incluido con Python; MySQL mediante `mysqlclient >=2.2.4,<3.0` |
| Imágenes / pagos | Pillow; SDK `transbank-sdk` |
| Pruebas backend | pytest y pytest-django; configuración en `backend/pytest.ini` |
| Lenguaje frontend | JavaScript ES modules |
| Interfaz / build | React `^18.3.1`, React DOM `^18.3.1`, Vite `^8.3.1`, plugin React `^4.3.2` |
| Navegación / HTTP / gráficos / iconos | React Router `^7.18.4`, Axios `^1.7.2`, Recharts `^2.13.0`, Lucide React `^0.453.0` |

**Observación de dependencias:** `backend/requirements.txt` declara dos rangos incompatibles para `transbank-sdk` (`>=6.1,<7` y `>=5,<6`). El conjunto no puede resolverse tal como está escrito; hay que acordar y conservar un único rango compatible antes de instalar dependencias desde cero. Este documento no elige una versión ni modifica el manifiesto.

## 5. Requisitos funcionales

Los requisitos siguientes expresan capacidades presentes en los modelos, vistas, rutas o pantallas del repositorio. La disponibilidad de cada operación sigue su autenticación y permisos.

### RF-01 — Identidad, sesión y perfil

1. El sistema debe permitir iniciar sesión y emitir tokens JWT de acceso y renovación.
2. Debe permitir registro por la API, consulta del usuario autenticado y renovación de token.
3. El usuario debe poder actualizar sus datos de perfil, fotografía, apodo y preferencias de visibilidad del teléfono, y cambiar su contraseña.
4. El sistema debe admitir el indicador de cambio de contraseña obligatorio.
5. La identidad visible debe usar el apodo solo cuando el usuario habilite esa preferencia y haya definido uno.

### RF-02 — Clubes y publicación

1. El sistema debe permitir administrar clubes y su información de contacto, descripción, disciplinas, logotipo y colores de marca.
2. Debe gestionar estados de verificación `PENDING`, `APPROVED` y `REJECTED`, documento y observación de revisión.
3. Un superusuario debe poder revisar clubes y actualizar su verificación.
4. Un club activo, aprobado y publicado debe poder aparecer en el directorio público y tener una página de detalle con planes activos.
5. La portada pública puede mostrar promoción, novedades de clubes y combates destacados.
6. La agenda pública debe consultar entrenamientos programados por intervalo de fechas, con un máximo de 31 días por consulta.

### RF-03 — Cuentas y miembros del club

1. El sistema debe contemplar roles de administrador, entrenador y deportista asociados a clubes.
2. El administrador debe poder gestionar miembros del club y las vistas administrativas correspondientes.
3. Las operaciones de cada usuario deben quedar limitadas al club y permisos autorizados; el superusuario puede operar en ámbito global.

### RF-04 — Deportistas y entrenadores

1. El sistema debe registrar fichas de deportista con datos personales y deportivos, estado, contacto de emergencia, experiencia, observaciones, categoría, peso registrado y guardia.
2. Debe permitir marcar un deportista como competidor, asignarle grupo y entrenador, y asociar una cuenta de usuario cuando corresponda.
3. Debe administrar perfiles de entrenador con especialidad, experiencia, título y biografía.
4. Debe permitir listar, crear y actualizar las fichas autorizadas; el acceso a datos personales debe respetar las reglas de privacidad.

### RF-05 — Grupos, clases y reservas

1. El sistema debe permitir organizar deportistas en grupos del club.
2. Debe crear entrenamientos con tipo de actividad, fecha, hora, duración, capacidad, entrenador, grupo, objetivos y estado.
3. Debe permitir definir horarios semanales recurrentes y generar/consultar sus ocurrencias.
4. El deportista debe poder reservar y cancelar cupos disponibles; no se debe admitir una reserva duplicada para el mismo deportista y clase.
5. Las reservas están sujetas a capacidad, estado de clase y, si corresponde, límite semanal del plan de membresía.
6. La reserva no equivale a asistencia registrada.

### RF-06 — Asistencia

1. El personal autorizado debe registrar asistencia por deportista y clase.
2. Los estados contemplados son presente, ausente, justificado y atrasado; una clase no debe tener registros duplicados para un mismo deportista.
3. La asistencia debe poder consultarse y utilizarse en indicadores del panel y en el cálculo de uso semanal de clases.

### RF-07 — Seguimiento deportivo y competición

1. El sistema debe registrar evaluaciones por deportista con fecha, dimensiones técnicas/físicas, fortalezas, áreas de mejora, objetivos y observaciones.
2. Debe mantener registros de peso fechados.
3. Debe registrar combates/resultados de tipo amateur, profesional o sparring; el historial sustenta el récord competitivo.
4. Debe permitir proponer acuerdos de combate entre clubes, responderlos y gestionar propuestas de emparejamiento de deportistas con estados de propuesta, contrapropuesta, acuerdo, rechazo o cancelación.
5. Los datos deportivos deben mantenerse asociados al club y deportista correspondientes.

### RF-08 — Planes y membresías

1. El administrador debe gestionar planes con precio, duración, límite semanal de clases, indicador premium y estado activo.
2. El sistema debe permitir solicitar una membresía desde la página pública o desde la cuenta del deportista.
3. Debe gestionar pago por transferencia o Webpay Plus, fecha de inicio/vencimiento, estados de membresía, comprobante, revisión y nota administrativa.
4. El administrador debe poder revisar comprobantes y aprobar o rechazar solicitudes según el flujo definido.
5. Debe contemplar renovación, membresías programadas y cancelación al final del período pagado.
6. Webpay debe iniciar el checkout y confirmar el resultado con Transbank antes de considerar aprobado el pago.

### RF-09 — Tienda y pedidos

1. El administrador debe mantener catálogo por club con categoría, SKU opcional, precio, stock, imagen y estado.
2. El usuario autenticado debe poder crear pedidos para los métodos disponibles: Webpay, transferencia o reserva para retiro.
3. El pedido debe conservar los productos, nombre y precio unitario al momento de la compra, cantidad, subtotal y total.
4. El sistema debe gestionar los estados del pedido, vencimiento de checkout y comprobantes de transferencia con revisión administrativa.
5. Debe liberar stock cuando se cancela o vence un checkout según las reglas del flujo.
6. Los resultados de pago deben validarse contra la orden y el monto esperados antes de marcar un pedido como pagado.

### RF-10 — Alertas y notificaciones

1. El personal autorizado debe gestionar alertas informativas, de advertencia o críticas, opcionalmente asociadas a un deportista, y marcar su resolución.
2. El usuario debe poder consultar sus notificaciones, revisar el contador de no leídas y actualizar su estado de lectura.
3. Las notificaciones pueden incluir tipo y URL de acción.

### RF-11 — Panel e informes

1. El panel del club debe resumir deportistas, grupos, entrenamientos, asistencia, tendencia de asistencia y estados de membresía.
2. Debe ofrecer períodos de 7, 30, 90 o 365 días.
3. El superusuario debe poder consultar indicadores globales, filtrar por estado de verificación o club y ver comparativas por club.
4. El administrador debe poder exportar CSV de deportistas, entrenamientos, asistencias, evaluaciones, pesos, combates y alertas.

### RF-12 — Documentación de API

El backend debe publicar el esquema OpenAPI y su interfaz Swagger en `/api/schema/` y `/api/docs/`, respectivamente.

## 6. Reglas de negocio relevantes

- Los clubes solo se exponen públicamente si están activos, aprobados y publicados.
- Un administrador de club pendiente puede tener acceso limitado a gestionar el proceso de verificación; la aprobación condiciona las demás operaciones del club.
- Los datos de negocio se aíslan por club; el superusuario es la excepción global prevista.
- El teléfono de un usuario puede ocultarse a otros miembros; el propio usuario y el administrador de su club pueden verlo.
- Las clases tienen capacidad y reservas únicas por deportista/clase; los planes pueden establecer clases por semana y un plan premium puede ser ilimitado.
- Los estados `PRESENT` y `LATE` cuentan como asistencia efectiva para las estadísticas de cuota semanal; `ABSENT` y `JUSTIFIED` no cuentan como asistencia.
- El récord de combate se deriva del historial y los combates de sparring no deben contarse como resultados competitivos.
- La membresía Webpay pagada puede requerir aprobación adicional del club antes de activarse; el flujo de transferencia también requiere revisión del comprobante.
- La integración de Webpay utiliza el checkout alojado de Transbank. El retorno del navegador no debe tratarse como confirmación suficiente sin validar la respuesta de Transbank, monto y orden.
- Los informes CSV excluyen el identificador de club y protegen celdas que podrían interpretarse como fórmulas.

## 7. Interfaces de la aplicación

### 7.1 Rutas principales del frontend

| Ruta | Uso |
| --- | --- |
| `/` | Portada pública; para una sesión activa redirige al espacio de trabajo. |
| `/gimnasios/:id` | Página pública de un club. |
| `/login` | Inicio de sesión. |
| `/dashboard`, `/global-admin` | Panel de club y panel global de superusuario. |
| `/athletes`, `/trainers` | Gestión de deportistas y entrenadores. |
| `/trainings`, `/fights` | Clases, reservas y gestión de combates/acuerdos. |
| `/notifications`, `/store`, `/plans`, `/memberships`, `/settings` | Notificaciones, tienda, planes, membresías y perfil/configuración. |
| `/competitors`, `/fight-agreements`, `/attendance`, `/alerts`, `/reports` | Rutas heredadas que redirigen a sus vistas integradas actuales. |

### 7.2 Agrupación de API

Las rutas raíz están definidas en `backend/boxtrack_api/urls.py`:

| Prefijo | Dominio |
| --- | --- |
| `/api/auth/` | Registro, login, refresh, perfil, miembros y contraseña. |
| `/api/public/clubs/` | Directorio, detalle, portada, agenda y solicitud pública de membresía. |
| `/api/clubs/` | Clubes, verificación, planes, publicación, marca y membresías. |
| `/api/athletes/`, `/api/trainers/`, `/api/groups/` | Plantel y organización del club. |
| `/api/trainings/`, `/api/attendance/` | Clases, horarios recurrentes, reservas y asistencia. |
| `/api/evaluations/`, `/api/weight/`, `/api/competitions/` | Seguimiento y combates/acuerdos. |
| `/api/alerts/`, `/api/notifications/` | Alertas y notificaciones. |
| `/api/dashboard/`, `/api/reports/` | Indicadores y exportaciones CSV. |
| `/api/store/` | Catálogo, pedidos, checkout y comprobantes. |

La API debe considerarse la fuente de autorización y reglas de negocio. No se incluyen aquí todos los métodos y parámetros de cada endpoint: para eso se debe consultar el esquema OpenAPI actualizado.

## 8. Requisitos no funcionales

### RNF-01 — Seguridad y autorización

- Todas las operaciones privadas deben requerir autenticación y autorización de backend.
- Las credenciales y secretos productivos deben venir del entorno, no del repositorio.
- Cuando `DEBUG=False`, la configuración exige claves de Django y JWT con longitudes mínimas; el despliegue productivo de Webpay exige URLs HTTPS y credenciales configuradas.
- Los archivos de verificación y comprobantes se guardan en almacenamiento privado y se entregan mediante endpoints protegidos.
- El acceso a datos personales debe respetar el club, rol, asignación y preferencias de privacidad aplicables.

### RNF-02 — Integridad y persistencia

- Las reglas centrales deben reforzarse con validación en servidor y restricciones relacionales/únicas cuando estén definidas.
- Las modificaciones de esquema deben implementarse con migraciones de Django; no editar manualmente tablas de producción.
- Los resultados de pagos deben validarse con Transbank y vincularse con la orden/membresía y monto esperados.

### RNF-03 — Localización y formatos

- Interfaz y validaciones orientadas a español de Chile; zona horaria del backend `America/Santiago`.
- La interfaz debe adaptarse a pantallas de escritorio y móviles; se usa CSS responsive en la aplicación.
- Fechas de API y formatos de presentación deben conservar coherencia con la zona horaria y fechas locales del club.

### RNF-04 — Mantenibilidad y compatibilidad

- El backend debe mantenerse dividido por dominios y probado con pytest/pytest-django.
- La API debe conservar un contrato inspeccionable mediante OpenAPI.
- Para desarrollo local, el README indica Python 3.11–3.12 y Node.js 20.19+ o 22.12+; confirmar estos rangos contra las versiones realmente instaladas y los requisitos de Vite al preparar cada entorno.

### RNF-05 — Rendimiento, disponibilidad y respaldo

El repositorio no fija objetivos medibles de disponibilidad, tiempos de respuesta, concurrencia, recuperación ante desastres, retención de respaldos ni observabilidad. Esos valores deben definirse antes de una puesta en producción; no deben interpretarse como garantizados por la arquitectura actual.

## 9. Configuración y ejecución para desarrollo

El README del repositorio contiene el procedimiento detallado. A nivel general:

1. Crear y activar un entorno virtual Python, instalar `backend/requirements.txt` y configurar `.env`.
2. Desde `backend`, ejecutar `python manage.py migrate` y `python manage.py runserver`.
3. Desde `frontend`, instalar dependencias con `npm install` y ejecutar `npm run dev`.
4. SQLite queda activa por defecto. Para MySQL, configurar las variables `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` y `USE_SQLITE_FALLBACK=False`.
5. Webpay lee `TRANSBANK_WEBPAY_ENV`, `TRANSBANK_COMMERCE_CODE`, `TRANSBANK_API_KEY`, `WEBPAY_BACKEND_BASE_URL` y `WEBPAY_FRONTEND_RETURN_URL`. No guardar valores secretos en documentación ni en el repositorio.
6. Ejecutar pruebas backend desde `backend` con `python -m pytest`.

No se declara un script `test` en `frontend/package.json`; la cobertura y ejecución de pruebas de frontend deben definirse si se incorporan.

## 10. Criterios de aceptación del alcance documentado

- Una solicitud privada sin autenticación no accede a recursos que requieren sesión.
- Un usuario no puede leer ni modificar datos de otro club mediante una ruta protegida.
- Un visitante solo ve clubes publicados, activos y aprobados.
- Una reserva válida respeta capacidad, unicidad y reglas del plan; el registro de asistencia es una operación separada.
- Una respuesta de pago no autorizada, con orden distinta o monto diferente no produce un estado de pago aprobado.
- Los paneles y exportaciones aplican ámbito de club y permisos de administrador/superusuario previstos.
- La aplicación puede ejecutarse en local con la base predeterminada SQLite una vez resuelto el conflicto de dependencias de Transbank.

## 11. Consideraciones y brechas a confirmar

1. **Dependencia Transbank:** existe conflicto de versiones en `requirements.txt`; resolverlo antes de validar una instalación limpia o fijar una versión reproducible.
2. **Producción:** el repositorio ofrece configuración MySQL y SQLite, pero no define infraestructura, despliegue, almacenamiento de objetos, HTTPS gestionado, respaldo ni monitoreo.
3. **Pruebas:** existen pruebas backend por aplicación y configuración pytest; la ejecución completa no forma parte de esta actualización documental. No se encontró configuración de pruebas automatizadas de frontend en `package.json`.
4. **Requisitos cuantitativos:** faltan objetivos acordados de rendimiento, disponibilidad, recuperación, accesibilidad y retención de datos.
5. **Pagos:** confirmar operativamente las credenciales/ambiente de Transbank y los procedimientos administrativos de comprobantes antes de producción.
6. **PWA:** hay manifiesto y recursos públicos, pero el alcance offline, instalación y notificaciones push no queda acreditado por los archivos inspeccionados.

## 12. Módulos backend identificados

`accounts`, `clubs`, `athletes`, `trainers`, `groups`, `trainings`, `attendance`, `evaluations`, `weight_tracking`, `competitions`, `alerts`, `notifications`, `dashboard`, `reports`, `store` y `common`.

`common` concentra utilidades de esquema español, permisos y lógica compartida de Webpay; `dashboard` y `reports` exponen consultas agregadas y exportación. Esta lista describe aplicaciones presentes en la configuración Django, no una garantía de que toda capacidad tenga interfaz completa para cada rol.
