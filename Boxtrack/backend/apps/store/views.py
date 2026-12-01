import mimetypes
import logging
import uuid
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlencode

from django.db import transaction
from django.db.models import F
from django.http import FileResponse, HttpResponseRedirect
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView
from requests.exceptions import RequestException
from transbank.common.integration_api_keys import IntegrationApiKeys
from transbank.common.integration_commerce_codes import IntegrationCommerceCodes
from transbank.error.transbank_error import TransbankError
from transbank.webpay.webpay_plus.transaction import Transaction as WebpayTransaction

from apps.accounts.models import User
from apps.common.webpay import (
    WebpayError,
    commit_webpay_transaction,
    create_webpay_transaction,
    is_approved_webpay_response,
    is_matching_webpay_response,
    webpay_frontend_redirect,
    webpay_is_available,
)
from apps.common.permissions import user_role
from apps.notifications.models import Notification
from apps.store.models import Order, OrderItem, Product, StoreSettings
from apps.store.serializers import OrderSerializer, OrderStatusSerializer, ProductSerializer

logger = logging.getLogger(__name__)


class StoreUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = 'El pago online no está configurado. Contacta al administrador del gimnasio.'
    default_code = 'payment_provider_unavailable'


def webpay_environment_available():
    environment = os.getenv('TRANSBANK_ENVIRONMENT', 'INTEGRATION').upper()
    if environment == 'INTEGRATION':
        return True
    if environment == 'PRODUCTION':
        return bool(os.getenv('TRANSBANK_COMMERCE_CODE') and os.getenv('TRANSBANK_API_KEY_SECRET'))
    return False


def get_webpay_transaction():
    environment = os.getenv('TRANSBANK_ENVIRONMENT', 'INTEGRATION').upper()
    commerce_code = os.getenv('TRANSBANK_COMMERCE_CODE')
    api_key_secret = os.getenv('TRANSBANK_API_KEY_SECRET')
    if environment == 'INTEGRATION':
        return WebpayTransaction.build_for_integration(
            commerce_code or IntegrationCommerceCodes.WEBPAY_PLUS,
            api_key_secret or IntegrationApiKeys.WEBPAY,
        )
    if environment == 'PRODUCTION' and commerce_code and api_key_secret:
        return WebpayTransaction.build_for_production(commerce_code, api_key_secret)
    raise StoreUnavailable(
        'Configura TRANSBANK_ENVIRONMENT como INTEGRATION o define credenciales de producción válidas.'
    )


class ProductPermission(permissions.BasePermission):
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return request.user.is_superuser or user_role(request.user) == 'ADMIN'

    def has_object_permission(self, request, view, obj):
        return request.user.is_superuser or obj.club_id == request.user.club_id


class ProductListCreateView(generics.ListCreateAPIView):
    serializer_class = ProductSerializer
    permission_classes = [permissions.IsAuthenticated, ProductPermission]

    def get_queryset(self):
        queryset = Product.objects.filter(club_id=self.request.user.club_id)
        if user_role(self.request.user) != 'ADMIN' and not self.request.user.is_superuser:
            queryset = queryset.filter(is_active=True)
        category = self.request.query_params.get('category')
        if category:
            queryset = queryset.filter(category=category)
        return queryset

    def perform_create(self, serializer):
        serializer.save(club=self.request.user.club)


class ProductDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ProductSerializer
    permission_classes = [permissions.IsAuthenticated, ProductPermission]

    def get_queryset(self):
        queryset = Product.objects.filter(club_id=self.request.user.club_id)
        if user_role(self.request.user) != 'ADMIN' and not self.request.user.is_superuser:
            queryset = queryset.filter(is_active=True)
        return queryset


class StoreCheckoutConfigView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        store_settings = StoreSettings.objects.filter(club_id=request.user.club_id).first()
        return Response({
            'webpay_available': webpay_is_available(),
            'webpay_mode': settings.TRANSBANK_WEBPAY_ENV if webpay_is_available() else '',
            'bank_transfer_instructions': store_settings.bank_transfer_instructions if store_settings else '',
        })

    def patch(self, request):
        if not request.user.is_superuser and user_role(request.user) != 'ADMIN':
            raise PermissionDenied('Solo el administrador puede configurar los datos bancarios del gimnasio.')
        instructions = request.data.get('bank_transfer_instructions')
        if not isinstance(instructions, str) or len(instructions) > 2000:
            raise ValidationError({'bank_transfer_instructions': 'Ingresa instrucciones de transferencia válidas (máximo 2000 caracteres).'})
        store_settings, _ = StoreSettings.objects.get_or_create(club=request.user.club)
        store_settings.bank_transfer_instructions = instructions.strip()
        store_settings.save(update_fields=['bank_transfer_instructions', 'updated_at'])
        return Response({'bank_transfer_instructions': store_settings.bank_transfer_instructions})


def release_order_stock(order):
    if order.stock_released:
        return
    for item in order.items.select_related('product'):
        Product.objects.filter(pk=item.product_id).update(stock=F('stock') + item.quantity)
    order.stock_released = True
    order.save(update_fields=['stock_released', 'updated_at'])


def release_expired_checkouts(club_id):
    expired_orders = Order.objects.filter(
        club_id=club_id,
        payment_method='WEBPAY',
        status='PENDING',
        stock_released=False,
        expires_at__lte=timezone.now(),
    )
    with transaction.atomic():
        for order in expired_orders.select_for_update():
            order.status = 'CANCELLED'
            order.checkout_token = ''
            order.checkout_url = ''
            order.save(update_fields=['status', 'checkout_token', 'checkout_url', 'updated_at'])
            release_order_stock(order)


def create_order_webpay_checkout(order):
    buy_order = f'BT{order.pk}-{uuid.uuid4().hex[:12]}'
    session_id = f'order-{order.pk}-{uuid.uuid4().hex[:12]}'
    return_url = (
        f'{settings.WEBPAY_BACKEND_BASE_URL}'
        f'{reverse("store-order-webpay-return", kwargs={"pk": order.pk})}'
    )
    checkout = create_webpay_transaction(
        buy_order,
        session_id,
        order.total,
        return_url,
    )
    order.payment_reference = buy_order
    order.checkout_url = checkout['url']
    order.checkout_token = checkout['token']
    order.save(update_fields=['payment_reference', 'checkout_url', 'checkout_token', 'updated_at'])
    return checkout


class OrderListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        release_expired_checkouts(request.user.club_id)
        queryset = Order.objects.filter(club_id=request.user.club_id).select_related('user').prefetch_related('items')
        if user_role(request.user) != 'ADMIN' and not request.user.is_superuser:
            queryset = queryset.filter(user=request.user)
        return Response(OrderSerializer(queryset, many=True).data)

    def post(self, request):
        release_expired_checkouts(request.user.club_id)
        items_data = request.data.get('items')
        payment_method = request.data.get('payment_method')
        if not isinstance(items_data, list) or not items_data:
            raise ValidationError({'items': 'Agrega al menos un producto al carrito.'})
        valid_methods = {choice[0] for choice in Order.PAYMENT_METHOD_CHOICES}
        if payment_method not in valid_methods:
            raise ValidationError({'payment_method': 'Selecciona un método de pago válido.'})
        if payment_method == 'BANK_TRANSFER':
            store_settings = StoreSettings.objects.filter(club_id=request.user.club_id).first()
            if not store_settings or not store_settings.bank_transfer_instructions.strip():
                raise ValidationError({'payment_method': 'El gimnasio aún no ha configurado los datos para transferencia bancaria.'})
        if payment_method == 'WEBPAY' and not webpay_is_available():
            raise StoreUnavailable()

        quantities = {}
        for entry in items_data:
            try:
                product_id = int(entry.get('product'))
                quantity = int(entry.get('quantity'))
            except (AttributeError, TypeError, ValueError):
                raise ValidationError({'items': 'Cada producto debe incluir un identificador y una cantidad válida.'})
            if quantity < 1 or quantity > 20:
                raise ValidationError({'items': 'La cantidad por producto debe estar entre 1 y 20.'})
            quantities[product_id] = quantities.get(product_id, 0) + quantity
            if quantities[product_id] > 20:
                raise ValidationError({'items': 'La cantidad máxima por producto es 20 unidades.'})

        with transaction.atomic():
            products = list(Product.objects.select_for_update().filter(
                club_id=request.user.club_id,
                is_active=True,
                pk__in=quantities,
            ).order_by('pk'))
            if len(products) != len(quantities):
                raise ValidationError({'items': 'Uno o más productos no están disponibles en este gimnasio.'})
            for product in products:
                if product.stock < quantities[product.pk]:
                    raise ValidationError({'items': f'Stock insuficiente para {product.name}. Disponibles: {product.stock}.'})

            total = sum(
                (product.price * quantities[product.pk] for product in products),
                Decimal('0'),
            )
            if payment_method == 'WEBPAY' and total != total.to_integral_value():
                raise ValidationError({'items': 'Webpay requiere que el total en pesos chilenos sea un monto entero.'})
            webpay_session_id = secrets.token_urlsafe(32) if payment_method == 'WEBPAY' else ''
            order = Order.objects.create(
                club=request.user.club,
                user=request.user,
                payment_method=payment_method,
                notes=request.data.get('notes', '').strip(),
                expires_at=timezone.now() + timedelta(minutes=30) if payment_method == 'WEBPAY' else None,
                total=total,
                webpay_session_id=webpay_session_id,
                expires_at=timezone.now() + timedelta(minutes=30) if payment_method in ('MERCADO_PAGO', 'WEBPAY') else None,
            )
            for product in products:
                quantity = quantities[product.pk]
                subtotal = product.price * quantity
                OrderItem.objects.create(
                    order=order,
                    product=product,
                    product_name=product.name,
                    unit_price=product.price,
                    quantity=quantity,
                    subtotal=subtotal,
                )
                Product.objects.filter(pk=product.pk).update(stock=F('stock') - quantity)

        checkout = None
        if payment_method == 'WEBPAY':
            try:
                checkout = create_order_webpay_checkout(order)
            except WebpayError as error:
                with transaction.atomic():
                    order.status = 'CANCELLED'
                    order.save(update_fields=['status', 'updated_at'])
                    release_order_stock(order)
                logger.exception('Could not create Transbank checkout for order %s.', order.pk)
                raise StoreUnavailable(str(error)) from error

        if payment_method == 'BANK_TRANSFER':
            Notification.objects.create(
                club=order.club,
                user=order.user,
                title='Pedido listo para enviar comprobante',
                message=f'Envía el comprobante de transferencia del pedido #{order.pk}. El gimnasio lo revisará y te notificará el resultado.',
                notification_type='ALERT',
                action_url='/store',
            )

        response_data = OrderSerializer(order).data
        if checkout:
            response_data['checkout_token'] = checkout['token']
            response_data['checkout_url'] = checkout['url']
        return Response(response_data, status=status.HTTP_201_CREATED)


class OrderDetailView(generics.RetrieveUpdateAPIView):
    serializer_class = OrderStatusSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = Order.objects.filter(club_id=self.request.user.club_id).select_related('user').prefetch_related('items')
        if user_role(self.request.user) != 'ADMIN' and not self.request.user.is_superuser:
            queryset = queryset.filter(user=self.request.user)
        return queryset

    def get(self, request, *args, **kwargs):
        return Response(OrderSerializer(self.get_object()).data)

    def patch(self, request, *args, **kwargs):
        order = self.get_object()
        if request.user.is_superuser or user_role(request.user) == 'ADMIN':
            serializer = self.get_serializer(order, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            new_status = serializer.validated_data.get('status', order.status)
            if order.payment_method == 'BANK_TRANSFER' and new_status in ('PAID', 'READY', 'COMPLETED') and order.proof_status != 'APPROVED':
                raise ValidationError({'status': 'Primero debes aprobar el comprobante de transferencia.'})
            if (
                order.payment_method == 'WEBPAY'
                and new_status in ('PAID', 'READY', 'COMPLETED')
                and order.status not in ('PAID', 'READY', 'COMPLETED')
            ):
                raise ValidationError({'status': 'Webpay Plus debe confirmar el pago antes de actualizar el pedido.'})
            if order.status in ('PAID', 'READY', 'COMPLETED') and new_status == 'CANCELLED':
                raise ValidationError({'status': 'Los pedidos pagados deben gestionarse como devolución; el sistema no emite reembolsos automáticamente.'})
            if new_status == 'CANCELLED' and order.status != 'CANCELLED':
                with transaction.atomic():
                    order.status = 'CANCELLED'
                    order.notes = serializer.validated_data.get('notes', order.notes)
                    update_fields = ['status', 'notes', 'updated_at']
                    if order.payment_method == 'WEBPAY':
                        order.checkout_token = ''
                        order.checkout_url = ''
                        update_fields.extend(['checkout_token', 'checkout_url'])
                    order.save(update_fields=update_fields)
                    release_order_stock(order)
            else:
                serializer.save()
        else:
            if order.user_id != request.user.id:
                raise PermissionDenied('Solo puedes consultar tus pedidos.')
            if set(request.data) != {'status'} or request.data.get('status') != 'CANCELLED' or order.status != 'PENDING':
                raise PermissionDenied('Solo puedes cancelar un pedido pendiente de pago.')
            with transaction.atomic():
                order.status = 'CANCELLED'
                update_fields = ['status', 'updated_at']
                if order.payment_method == 'WEBPAY':
                    order.checkout_token = ''
                    order.checkout_url = ''
                    update_fields.extend(['checkout_token', 'checkout_url'])
                order.save(update_fields=update_fields)
                release_order_stock(order)
        return Response(OrderSerializer(order).data)


class OrderWebpayCheckoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if not webpay_is_available():
            raise StoreUnavailable()
        release_expired_checkouts(request.user.club_id)
        order = get_object_or_404(
            Order.objects.filter(
                club_id=request.user.club_id,
                user=request.user,
                payment_method='WEBPAY',
                status='PENDING',
                expires_at__gt=timezone.now(),
            ),
            pk=pk,
        )
        if not order.checkout_token or not order.checkout_url:
            raise ValidationError({'order': 'Este pedido ya no tiene una sesión de pago activa. Crea un nuevo pedido.'})
        return Response({
            'checkout_url': order.checkout_url,
            'checkout_token': order.checkout_token,
        })


class OrderWebpayReturnView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request, pk):
        return self.finish(request, pk)

    def get(self, request, pk):
        return self.finish(request, pk)

    def finish(self, request, pk):
        token = request.data.get('token_ws') or request.query_params.get('token_ws')
        cancelled_token = request.data.get('TBK_TOKEN') or request.query_params.get('TBK_TOKEN')
        cancelled_order = request.data.get('TBK_ORDEN_COMPRA') or request.query_params.get('TBK_ORDEN_COMPRA')

        with transaction.atomic():
            order = get_object_or_404(
                Order.objects.select_for_update().select_related('club', 'user'),
                pk=pk,
                payment_method='WEBPAY',
            )
            if order.status == 'PAID' and token and token == order.checkout_token:
                return webpay_frontend_redirect('success', 'order', order.pk)
            if order.status != 'PENDING':
                return webpay_frontend_redirect('error', 'order', order.pk)

            if cancelled_token:
                if cancelled_order != order.payment_reference or cancelled_token != order.checkout_token:
                    return webpay_frontend_redirect('error', 'order', order.pk)
                order.status = 'CANCELLED'
                order.checkout_token = ''
                order.checkout_url = ''
                order.save(update_fields=['status', 'checkout_token', 'checkout_url', 'updated_at'])
                release_order_stock(order)
                return webpay_frontend_redirect('cancelled', 'order', order.pk)

            if not token or token != order.checkout_token:
                return webpay_frontend_redirect('error', 'order', order.pk)
            try:
                response = commit_webpay_transaction(token)
            except WebpayError:
                logger.exception('Could not commit Transbank payment for order %s.', order.pk)
                return webpay_frontend_redirect('error', 'order', order.pk)

            if not is_matching_webpay_response(response, order.payment_reference, order.total):
                logger.error('Transbank response did not match order %s.', order.pk)
                return webpay_frontend_redirect('error', 'order', order.pk)

            approved = is_approved_webpay_response(response, order.payment_reference, order.total)
            order.status = 'PAID' if approved else 'CANCELLED'
            if not approved:
                order.checkout_token = ''
                order.checkout_url = ''
            order.save(update_fields=['status', 'checkout_token', 'checkout_url', 'updated_at'])
            if not approved:
                release_order_stock(order)
            Notification.objects.create(
                club=order.club,
                user=order.user,
                title='Pago Webpay aprobado' if approved else 'Pago Webpay rechazado',
                message=(
                    f'Transbank confirmó el pago del pedido #{order.pk}.'
                    if approved else
                    f'Transbank rechazó el pago del pedido #{order.pk}. El stock fue liberado.'
                ),
                notification_type='ALERT',
                action_url='/store',
            )
        return webpay_frontend_redirect('success' if approved else 'rejected', 'order', order.pk)


class OrderPaymentProofUploadView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    allowed_extensions = {'.pdf', '.jpg', '.jpeg', '.png', '.webp'}
    allowed_mime_types = {'application/pdf', 'image/jpeg', 'image/png', 'image/webp'}

    @staticmethod
    def has_allowed_signature(upload):
        header = upload.read(12)
        upload.seek(0)
        return (
            header.startswith(b'%PDF-')
            or header.startswith(b'\xff\xd8\xff')
            or header.startswith(b'\x89PNG\r\n\x1a\n')
            or (header.startswith(b'RIFF') and header[8:12] == b'WEBP')
        )

    def post(self, request, pk):
        queryset = Order.objects.select_related('club', 'user')
        if not request.user.is_superuser:
            queryset = queryset.filter(club_id=request.user.club_id)
        order = get_object_or_404(queryset, pk=pk)
        if order.user_id != request.user.id:
            raise PermissionDenied('Solo puedes enviar el comprobante de tu propio pedido.')
        if order.payment_method != 'BANK_TRANSFER' or order.status != 'PENDING':
            raise ValidationError({'order': 'Este pedido no está esperando un comprobante de transferencia.'})
        if order.proof_status == 'SUBMITTED':
            raise ValidationError({'proof': 'El comprobante ya está en revisión; espera la respuesta del gimnasio.'})

        proof = request.FILES.get('proof')
        if not proof:
            raise ValidationError({'proof': 'Selecciona una imagen o PDF del comprobante.'})
        extension = Path(proof.name).suffix.lower()
        if extension not in self.allowed_extensions or proof.content_type not in self.allowed_mime_types:
            raise ValidationError({'proof': 'Usa un comprobante en PDF, JPG, PNG o WEBP.'})
        if proof.size > 5 * 1024 * 1024:
            raise ValidationError({'proof': 'El archivo no puede superar los 5 MB.'})
        if not self.has_allowed_signature(proof):
            raise ValidationError({'proof': 'El contenido del archivo no coincide con una imagen o PDF válido.'})

        old_proof = order.payment_proof
        order.payment_proof = proof
        order.proof_status = 'SUBMITTED'
        order.proof_review_note = ''
        order.proof_reviewed_by = None
        order.proof_reviewed_at = None
        order.save(update_fields=[
            'payment_proof', 'proof_status', 'proof_review_note',
            'proof_reviewed_by', 'proof_reviewed_at', 'updated_at'
        ])
        if old_proof:
            old_proof.delete(save=False)

        Notification.objects.create(
            club=order.club,
            user=order.user,
            title='Comprobante en revisión',
            message=f'Recibimos el comprobante del pedido #{order.pk}. Te notificaremos cuando el gimnasio lo revise.',
            notification_type='ALERT',
            action_url='/store',
        )
        admin_users = User.objects.filter(club=order.club, role__name='ADMIN', is_active=True)
        for admin_user in admin_users:
            Notification.objects.create(
                club=order.club,
                user=admin_user,
                title='Comprobante pendiente de revisión',
                message=f'El pedido #{order.pk} de {order.user.get_full_name() or order.user.username} requiere validar una transferencia.',
                notification_type='ALERT',
                action_url='/store',
            )
        return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)


class OrderPaymentProofDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        queryset = Order.objects.select_related('club', 'user')
        if not request.user.is_superuser:
            queryset = queryset.filter(club_id=request.user.club_id)
        order = get_object_or_404(queryset, pk=pk)
        if order.user_id != request.user.id and user_role(request.user) != 'ADMIN' and not request.user.is_superuser:
            raise PermissionDenied('No tienes permisos para revisar este comprobante.')
        if not order.payment_proof:
            raise ValidationError({'proof': 'Este pedido todavía no tiene un comprobante.'})
        content_type = mimetypes.guess_type(order.payment_proof.name)[0] or 'application/octet-stream'
        return FileResponse(order.payment_proof.open('rb'), content_type=content_type, filename=Path(order.payment_proof.name).name)


class OrderPaymentProofReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if not request.user.is_superuser and user_role(request.user) != 'ADMIN':
            raise PermissionDenied('Solo el administrador del gimnasio puede revisar comprobantes.')
        queryset = Order.objects.select_for_update().select_related('user', 'club')
        if not request.user.is_superuser:
            queryset = queryset.filter(club_id=request.user.club_id)
        decision = request.data.get('decision')
        note = str(request.data.get('note', '')).strip()[:500]
        if decision not in ('APPROVE', 'REJECT'):
            raise ValidationError({'decision': 'Selecciona aprobar o rechazar el comprobante.'})
        if decision == 'REJECT' and not note:
            raise ValidationError({'note': 'Explica brevemente por qué se rechaza el comprobante.'})

        with transaction.atomic():
            order = get_object_or_404(queryset, pk=pk)
            if order.payment_method != 'BANK_TRANSFER' or order.status != 'PENDING' or not order.payment_proof:
                raise ValidationError({'order': 'El pedido no tiene un comprobante pendiente de revisión.'})
            if order.proof_status != 'SUBMITTED':
                raise ValidationError({'proof': 'El comprobante ya fue revisado o no se ha enviado.'})
            proof_status = 'APPROVED' if decision == 'APPROVE' else 'REJECTED'
            order.mark_proof_reviewed(request.user, proof_status, note)
            if decision == 'APPROVE':
                order.status = 'PAID'
                notification_title = 'Pago aprobado'
                notification_message = f'El comprobante del pedido #{order.pk} fue aprobado. El gimnasio preparará tu reserva para retiro.'
            else:
                notification_title = 'Comprobante rechazado'
                notification_message = f'No pudimos aprobar el comprobante del pedido #{order.pk}. Revisa el motivo y vuelve a enviarlo.'
                if note:
                    notification_message = f'{notification_message} Motivo: {note}'
            order.save(update_fields=[
                'status', 'proof_status', 'proof_review_note', 'proof_reviewed_by',
                'proof_reviewed_at', 'updated_at'
            ])
            Notification.objects.create(
                club=order.club,
                user=order.user,
                title=notification_title,
                message=notification_message,
                notification_type='ALERT',
                action_url='/store',
            )
        return Response(OrderSerializer(order).data)
