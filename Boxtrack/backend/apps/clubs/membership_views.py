import mimetypes
import logging
import re
import uuid
from pathlib import Path
from datetime import date, timedelta

from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.conf import settings
from django.db import transaction
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from rest_framework import generics, permissions, serializers, status
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Role, User
from apps.athletes.models import Athlete
from apps.clubs.models import Club, Plan, PlanMembership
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
from apps.store.models import StoreSettings
from apps.trainings.quotas import weekly_quota_stats

logger = logging.getLogger(__name__)


class MembershipWebpayUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = 'Webpay Plus no está configurado. Contacta al administrador del gimnasio.'
    default_code = 'payment_provider_unavailable'


def validate_membership_proof(proof):
    allowed_extensions = {'.pdf', '.jpg', '.jpeg', '.png', '.webp'}
    allowed_types = {'application/pdf', 'image/jpeg', 'image/png', 'image/webp'}
    extension = Path(proof.name).suffix.lower()
    header = proof.read(12)
    proof.seek(0)
    valid_signature = (
        header.startswith(b'%PDF-')
        or header.startswith(b'\xff\xd8\xff')
        or header.startswith(b'\x89PNG\r\n\x1a\n')
        or (header.startswith(b'RIFF') and header[8:12] == b'WEBP')
    )
    if extension not in allowed_extensions or proof.content_type not in allowed_types or not valid_signature:
        raise serializers.ValidationError('Sube un comprobante válido en PDF, JPG, PNG o WEBP.')
    if proof.size > 5 * 1024 * 1024:
        raise serializers.ValidationError('El comprobante no puede superar los 5 MB.')
    return proof


class MembershipSignupSerializer(serializers.Serializer):
    plan = serializers.IntegerField()
    username = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, validators=[validate_password])
    first_name = serializers.CharField(max_length=100)
    last_name = serializers.CharField(max_length=100)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    proof = serializers.FileField(write_only=True)

    def validate_username(self, value):
        value = value.strip()
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError('Este nombre de usuario ya está en uso.')
        return value

    def validate_email(self, value):
        value = value.strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('Este correo ya está registrado.')
        return value

    def validate_first_name(self, value):
        value = ' '.join(value.split())
        if not value:
            raise serializers.ValidationError('Ingresa tu nombre.')
        return value

    def validate_last_name(self, value):
        value = ' '.join(value.split())
        if not value:
            raise serializers.ValidationError('Ingresa tu apellido.')
        return value

    def validate_proof(self, proof):
        return validate_membership_proof(proof)

    def validate_phone(self, value):
        normalized = re.sub(r'[\s().-]', '', value)
        if normalized and not re.fullmatch(r'\+?[1-9]\d{7,14}', normalized):
            raise serializers.ValidationError('Ingresa un teléfono válido con código de país.')
        return normalized

    def validate(self, attrs):
        club = self.context['club']
        plan = get_object_or_404(Plan, pk=attrs['plan'], club=club, is_active=True)
        instructions = StoreSettings.objects.filter(club=club).values_list(
            'bank_transfer_instructions', flat=True
        ).first()
        if not instructions or not instructions.strip():
            raise serializers.ValidationError({
                'plan': 'El gimnasio aún no ha configurado las instrucciones para transferencias.'
            })
        attrs['plan_instance'] = plan

        return attrs

    @transaction.atomic
    def create(self, validated_data):
        plan = validated_data.pop('plan_instance')
        validated_data.pop('plan')
        password = validated_data.pop('password')
        proof = validated_data.pop('proof')
        role, _ = Role.objects.get_or_create(name='ATHLETE', defaults={'description': 'Deportista'})
        user = User.objects.create_user(
            username=validated_data.pop('username'),
            email=validated_data.pop('email'),
            password=password,
            first_name=validated_data.pop('first_name'),
            last_name=validated_data.pop('last_name'),
            phone=validated_data.pop('phone', ''),
            role=role,
            club=plan.club,
            is_active=False,
        )
        athlete = Athlete.objects.create(
            club=plan.club,
            user=user,
            first_name=user.first_name,
            last_name=user.last_name,
            phone=user.phone,
            status='INACTIVE',
        )
        membership = PlanMembership.objects.create(
            club=plan.club,
            plan=plan,
            user=user,
            athlete=athlete,
            price_at_signup=plan.price,
            payment_proof=proof,
        )
        for admin in User.objects.filter(club=plan.club, role__name='ADMIN', is_active=True):
            Notification.objects.create(
                club=plan.club,
                user=admin,
                title='Nueva solicitud de plan',
                message=(
                    f'{user.get_full_name() or user.username} solicitó {plan.name} con transferencia.'
                    if membership.payment_method == 'BANK_TRANSFER'
                    else f'{user.get_full_name() or user.username} inició un pago Webpay Plus para {plan.name}.'
                ),
                notification_type='ALERT',
                action_url='/memberships',
            )
        return membership


def synchronize_membership_statuses(user):
    today = timezone.localdate()
    with transaction.atomic():
        PlanMembership.objects.filter(
            user=user,
            status='ACTIVE',
            expires_on__lt=today,
        ).update(status='EXPIRED', updated_at=timezone.now())
        PlanMembership.objects.filter(
            user=user,
            status='SCHEDULED',
            expires_on__lt=today,
        ).update(status='EXPIRED', updated_at=timezone.now())
        has_active = PlanMembership.objects.filter(
            user=user,
            status='ACTIVE',
            starts_on__lte=today,
            expires_on__gte=today,
        ).exists()
        if not has_active:
            upcoming = PlanMembership.objects.select_for_update().filter(
                user=user,
                status='SCHEDULED',
                starts_on__lte=today,
                expires_on__gte=today,
            ).order_by('starts_on', 'created_at').first()
            if upcoming:
                upcoming.status = 'ACTIVE'
                upcoming.save(update_fields=['status', 'updated_at'])


class MembershipSignupView(generics.CreateAPIView):
    serializer_class = MembershipSignupSerializer
    permission_classes = [permissions.AllowAny]
    parser_classes = [MultiPartParser, FormParser]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['club'] = get_object_or_404(
            Club,
            pk=self.kwargs['club_id'],
            verification_status='APPROVED',
            is_public=True,
            is_active=True,
        )
        return context

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        membership = serializer.save()
        return Response(
            {
                'detail': 'Solicitud enviada. El gimnasio revisará el comprobante y aprobará tu ingreso.',
                'status': membership.status,
            },
            status=status.HTTP_201_CREATED,
        )


class MembershipSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source='plan.name', read_only=True)
    plan_duration = serializers.CharField(source='plan.duration', read_only=True)
    classes_per_week = serializers.IntegerField(source='plan.classes_per_week', read_only=True)
    is_premium = serializers.BooleanField(source='plan.is_premium', read_only=True)
    athlete_name = serializers.CharField(source='athlete.display_name', read_only=True)
    user_email = serializers.EmailField(source='user.email', read_only=True)
    has_payment_proof = serializers.SerializerMethodField()
    suggested_start_on = serializers.SerializerMethodField()

    class Meta:
        model = PlanMembership
        fields = [
            'id', 'plan', 'plan_name', 'plan_duration', 'classes_per_week', 'is_premium',
            'athlete_name', 'user_email', 'price_at_signup', 'starts_on', 'expires_on',
            'status', 'review_note', 'created_at', 'has_payment_proof',
            'payment_method', 'payment_status', 'payment_reference',
            'cancel_at_period_end', 'suggested_start_on',
        ]

    def get_has_payment_proof(self, membership):
        return bool(membership.payment_proof)

    def get_suggested_start_on(self, membership):
        today = timezone.localdate()
        active = PlanMembership.objects.filter(
            user=membership.user,
            status='ACTIVE',
            expires_on__gte=today,
        ).exclude(pk=membership.pk).order_by('-expires_on').first()
        if active:
            return (active.expires_on + timedelta(days=1)).isoformat()
        return today.isoformat()


class AthleteMembershipRequestSerializer(serializers.Serializer):
    plan = serializers.IntegerField()
    payment_method = serializers.ChoiceField(choices=('BANK_TRANSFER', 'WEBPAY'), default='BANK_TRANSFER')
    proof = serializers.FileField(write_only=True, required=False)

    def validate_plan(self, value):
        user = self.context['request'].user
        return get_object_or_404(Plan, pk=value, club_id=user.club_id, is_active=True)

    def validate_proof(self, proof):
        return validate_membership_proof(proof)

    def validate(self, attrs):
        user = self.context['request'].user
        if user_role(user) != 'ATHLETE' or not user.club_id:
            raise serializers.ValidationError({'detail': 'Solo un deportista asociado a un gimnasio puede solicitar un plan.'})
        athlete = Athlete.objects.filter(user=user, club_id=user.club_id, status='ACTIVE').first()
        if not athlete:
            raise serializers.ValidationError({'detail': 'No encontramos una ficha de deportista activa para esta cuenta.'})
        payment_method = attrs['payment_method']
        if payment_method == 'BANK_TRANSFER':
            if not attrs.get('proof'):
                raise serializers.ValidationError({'proof': 'Adjunta el comprobante de transferencia.'})
            instructions = StoreSettings.objects.filter(club_id=user.club_id).values_list(
                'bank_transfer_instructions', flat=True
            ).first()
            if not instructions or not instructions.strip():
                raise serializers.ValidationError({'detail': 'El gimnasio aún no ha configurado las instrucciones para transferencias.'})
        elif not webpay_is_available():
            raise MembershipWebpayUnavailable()
        attrs['athlete'] = athlete
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        user = User.objects.select_for_update().get(pk=self.context['request'].user.pk)
        today = timezone.localdate()
        synchronize_membership_statuses(user)
        PlanMembership.objects.filter(
            user=user,
            status='ACTIVE',
            expires_on__lt=today,
        ).update(status='EXPIRED', updated_at=timezone.now())
        if PlanMembership.objects.filter(user=user, status__in=('PENDING', 'SCHEDULED')).exists():
            raise serializers.ValidationError({'detail': 'Ya tienes una solicitud pendiente o una renovación programada.'})
        plan = validated_data['plan']
        membership = PlanMembership.objects.create(
            club=plan.club,
            plan=plan,
            user=user,
            athlete=validated_data['athlete'],
            price_at_signup=plan.price,
            payment_method=validated_data['payment_method'],
            payment_proof=validated_data.get('proof'),
        )
        for admin in User.objects.filter(club=plan.club, role__name='ADMIN', is_active=True):
            Notification.objects.create(
                club=plan.club,
                user=admin,
                title='Nueva solicitud de plan',
                message=(
                    f'{user.get_full_name() or user.username} envió un comprobante de transferencia para {plan.name}.'
                    if membership.payment_method == 'BANK_TRANSFER'
                    else f'{user.get_full_name() or user.username} solicitó un pago Webpay Plus para {plan.name}.'
                ),
                notification_type='ALERT',
                action_url='/memberships',
            )
        return membership


class AthleteMembershipRequestView(generics.CreateAPIView):
    serializer_class = AthleteMembershipRequestSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            membership = serializer.save()
            checkout = None
            if membership.payment_method == 'WEBPAY':
                try:
                    checkout = create_membership_webpay_checkout(membership)
                except WebpayError as error:
                    logger.exception('Could not create Transbank checkout for membership %s.', membership.pk)
                    raise MembershipWebpayUnavailable(str(error)) from error
        return Response({
            'detail': (
                'Solicitud enviada. El gimnasio revisará el comprobante y aprobará tu plan.'
                if membership.payment_method == 'BANK_TRANSFER'
                else 'Solicitud creada. Completa el pago en la página segura de Transbank y espera la aprobación del gimnasio.'
            ),
            'id': membership.pk,
            'status': membership.status,
            'plan_name': membership.plan.name,
            'price_at_signup': membership.price_at_signup,
            'checkout_url': checkout['url'] if checkout else '',
            'checkout_token': checkout['token'] if checkout else '',
        }, status=status.HTTP_201_CREATED)


class AthleteMembershipView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if user_role(request.user) != 'ATHLETE':
            raise PermissionDenied('Esta información está disponible para deportistas.')
        synchronize_membership_statuses(request.user)
        queryset = PlanMembership.objects.filter(user=request.user).select_related(
            'plan', 'athlete', 'user', 'club'
        )
        current = queryset.filter(
            status='ACTIVE',
            starts_on__lte=timezone.localdate(),
            expires_on__gte=timezone.localdate(),
        ).first()
        next_membership = queryset.filter(status__in=('PENDING', 'SCHEDULED')).first()
        membership = current or next_membership or queryset.first()
        if not membership:
            return Response(None)
        data = MembershipSerializer(membership).data
        data['next_membership'] = (
            MembershipSerializer(next_membership).data
            if next_membership and next_membership.pk != membership.pk
            else None
        )
        return Response(data)


class ClubMembershipListView(generics.ListAPIView):
    serializer_class = MembershipSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if user_role(self.request.user) != 'ADMIN' and not self.request.user.is_superuser:
            raise PermissionDenied('Solo el administrador del club puede revisar solicitudes de planes.')
        queryset = PlanMembership.objects.select_related('plan', 'athlete', 'user', 'club')
        if not self.request.user.is_superuser:
            queryset = queryset.filter(club_id=self.request.user.club_id)
        return queryset


class CurrentMembershipView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if user_role(request.user) != 'ATHLETE':
            raise PermissionDenied('Esta información está disponible para deportistas.')
        synchronize_membership_statuses(request.user)
        today = timezone.localdate()
        membership = PlanMembership.objects.filter(
            user=request.user,
            status='ACTIVE',
            starts_on__lte=today,
            expires_on__gte=today,
        ).select_related('plan').first()
        if not membership:
            return Response(None)
        requested_week = request.query_params.get('week_start')
        try:
            week_start = date.fromisoformat(requested_week) if requested_week else today - timedelta(days=today.weekday())
        except ValueError:
            raise ValidationError({'week_start': 'Usa una fecha válida que comience en lunes.'})
        if week_start.weekday() != 0:
            raise ValidationError({'week_start': 'La semana debe comenzar el lunes.'})
        quota = weekly_quota_stats(membership.athlete, week_start)
        weekly_limit = membership.plan.classes_per_week
        data = MembershipSerializer(membership).data
        data.update({
            'classes_used_this_week': quota['attended'],
            'classes_reserved_this_week': quota['used'],
            'classes_remaining_this_week': (
                None if weekly_limit is None else max(0, weekly_limit - quota['used'])
            ),
        })
        return Response(data)


class MembershipReviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if user_role(request.user) != 'ADMIN' and not request.user.is_superuser:
            raise PermissionDenied('Solo el administrador del club puede revisar solicitudes.')
        decision = request.data.get('decision')
        if decision not in ('APPROVE', 'REJECT'):
            raise ValidationError({'decision': 'Selecciona aprobar o rechazar.'})
        note = str(request.data.get('note', '')).strip()[:500]
        if decision == 'REJECT' and not note:
            raise ValidationError({'note': 'Explica brevemente por qué se rechaza la solicitud.'})

        with transaction.atomic():
            queryset = PlanMembership.objects.select_for_update().select_related('club', 'user', 'athlete')
            if not request.user.is_superuser:
                queryset = queryset.filter(club_id=request.user.club_id)
            membership = get_object_or_404(queryset, pk=pk, status='PENDING')
            if decision == 'APPROVE':
                if not membership.club.is_active or membership.club.verification_status != 'APPROVED':
                    raise ValidationError({'club': 'El gimnasio debe estar aprobado y activo para habilitar nuevos deportistas.'})
                date_serializer = MembershipApprovalDatesSerializer(data=request.data)
                date_serializer.is_valid(raise_exception=True)
                starts_on = date_serializer.validated_data['starts_on']
                membership.expires_on = date_serializer.validated_data['expires_on']
                if membership.payment_method == 'WEBPAY' and membership.payment_status != 'PAID':
                    raise ValidationError({'payment_status': 'El pago Webpay Plus debe estar confirmado antes de activar el plan.'})
                current = PlanMembership.objects.select_for_update().filter(
                    user=membership.user,
                    status='ACTIVE',
                    expires_on__gte=timezone.localdate(),
                ).exclude(pk=membership.pk).order_by('-expires_on').first()
                if current and starts_on <= current.expires_on:
                    raise ValidationError({
                        'starts_on': f'La renovación debe comenzar después del vencimiento actual ({current.expires_on.isoformat()}).'
                    })
                membership.starts_on = starts_on
                membership.status = 'SCHEDULED' if starts_on > timezone.localdate() else 'ACTIVE'
                if membership.payment_method == 'BANK_TRANSFER':
                    membership.payment_status = 'PAID'
                membership.user.is_active = True
                membership.user.save(update_fields=['is_active', 'updated_at'])
                membership.athlete.status = 'ACTIVE'
                athlete_fields = ['status', 'updated_at']
                if current is None:
                    membership.athlete.admission_date = membership.starts_on
                    athlete_fields.append('admission_date')
                membership.athlete.save(update_fields=athlete_fields)
            else:
                membership.status = 'REJECTED'
            membership.reviewed_by = request.user
            membership.reviewed_at = timezone.now()
            membership.review_note = note
            membership.save()
            Notification.objects.create(
                club=membership.club,
                user=membership.user,
                title='Solicitud de plan revisada',
                message=(
                    (
                        f'Tu renovación fue aprobada y comenzará el {membership.starts_on.isoformat()}.'
                        if membership.status == 'SCHEDULED'
                        else 'Tu ingreso fue aprobado. Ya puedes iniciar sesión y reservar clases.'
                    )
                    if decision == 'APPROVE'
                    else f'Tu solicitud fue rechazada. Motivo: {note}'
                ),
                notification_type='ALERT',
                action_url='/trainings',
            )
        return Response(MembershipSerializer(membership).data)


class MembershipCancelView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if user_role(request.user) != 'ATHLETE':
            raise PermissionDenied('Solo los deportistas pueden actualizar la cancelación de su plan.')
        cancel = request.data.get('cancel')
        if not isinstance(cancel, bool):
            raise ValidationError({'cancel': 'Indica si deseas cancelar al fin del período.'})
        today = timezone.localdate()
        with transaction.atomic():
            membership = PlanMembership.objects.select_for_update().filter(
                user=request.user,
                status='ACTIVE',
                starts_on__lte=today,
                expires_on__gte=today,
            ).select_related('plan', 'athlete', 'user', 'club').first()
            if not membership:
                raise ValidationError({'membership': 'No tienes un plan vigente para cancelar.'})
            membership.cancel_at_period_end = cancel
            membership.save(update_fields=['cancel_at_period_end', 'updated_at'])
            Notification.objects.create(
                club=membership.club,
                user=request.user,
                title='Cancelación de plan actualizada',
                message=(
                    f'El plan {membership.plan.name} se mantendrá vigente hasta el {membership.expires_on}.'
                    if cancel
                    else f'Se revirtió la cancelación del plan {membership.plan.name}.'
                ),
                notification_type='ALERT',
                action_url='/store',
            )
        return Response(MembershipSerializer(membership).data)


def create_membership_webpay_checkout(membership):
    buy_order = f'MEM{membership.pk}-{uuid.uuid4().hex[:12]}'
    session_id = f'membership-{membership.pk}-{uuid.uuid4().hex[:12]}'
    return_url = (
        f'{settings.WEBPAY_BACKEND_BASE_URL}'
        f'{reverse("membership-webpay-return", kwargs={"pk": membership.pk})}'
    )
    checkout = create_webpay_transaction(
        buy_order,
        session_id,
        membership.price_at_signup,
        return_url,
    )
    membership.payment_reference = buy_order
    membership.checkout_url = checkout['url']
    membership.checkout_token = checkout['token']
    membership.checkout_expires_at = timezone.now() + timedelta(minutes=30)
    membership.payment_status = 'PENDING'
    membership.save(update_fields=[
        'payment_reference', 'checkout_url', 'checkout_token',
        'checkout_expires_at', 'payment_status', 'updated_at',
    ])
    return checkout


class MembershipWebpayCheckoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        if user_role(request.user) != 'ATHLETE':
            raise PermissionDenied('Solo el deportista titular puede realizar este pago.')
        if not webpay_is_available():
            raise MembershipWebpayUnavailable()

        with transaction.atomic():
            membership = get_object_or_404(
                PlanMembership.objects.select_for_update().select_related('club', 'plan'),
                pk=pk,
                user=request.user,
                status='PENDING',
                payment_method='WEBPAY',
            )
            if membership.payment_status == 'PAID':
                raise ValidationError({'payment_status': 'Este plan ya tiene el pago aprobado.'})
            if (
                membership.checkout_token
                and membership.checkout_url
                and membership.checkout_expires_at
                and membership.checkout_expires_at > timezone.now()
            ):
                checkout = {
                    'url': membership.checkout_url,
                    'token': membership.checkout_token,
                }
            else:
                try:
                    checkout = create_membership_webpay_checkout(membership)
                except WebpayError as error:
                    logger.exception('Could not create Transbank checkout for membership %s.', membership.pk)
                    raise MembershipWebpayUnavailable(str(error)) from error
        return Response({
            'checkout_url': checkout['url'],
            'checkout_token': checkout['token'],
        })


class MembershipWebpayReturnView(APIView):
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
            membership = get_object_or_404(
                PlanMembership.objects.select_for_update().select_related('club', 'plan'),
                pk=pk,
                payment_method='WEBPAY',
            )
            if membership.payment_status == 'PAID' and token and token == membership.checkout_token:
                return webpay_frontend_redirect('success', 'membership', membership.pk)
            if membership.status != 'PENDING':
                return webpay_frontend_redirect('error', 'membership', membership.pk)

            if cancelled_token:
                if cancelled_order != membership.payment_reference or cancelled_token != membership.checkout_token:
                    return webpay_frontend_redirect('error', 'membership', membership.pk)
                membership.payment_status = 'REJECTED'
                membership.checkout_token = ''
                membership.checkout_expires_at = None
                membership.save(update_fields=[
                    'payment_status', 'checkout_token', 'checkout_expires_at', 'updated_at',
                ])
                return webpay_frontend_redirect('cancelled', 'membership', membership.pk)

            if not token or token != membership.checkout_token:
                return webpay_frontend_redirect('error', 'membership', membership.pk)
            try:
                response = commit_webpay_transaction(token)
            except WebpayError:
                logger.exception('Could not commit Transbank payment for membership %s.', membership.pk)
                return webpay_frontend_redirect('error', 'membership', membership.pk)

            if not is_matching_webpay_response(
                response,
                membership.payment_reference,
                membership.price_at_signup,
            ):
                logger.error('Transbank response did not match membership %s.', membership.pk)
                return webpay_frontend_redirect('error', 'membership', membership.pk)

            approved = is_approved_webpay_response(
                response,
                membership.payment_reference,
                membership.price_at_signup,
            )
            membership.payment_status = 'PAID' if approved else 'REJECTED'
            membership.checkout_expires_at = None
            if not approved:
                membership.checkout_token = ''
            membership.save(update_fields=[
                'payment_status', 'checkout_token', 'checkout_expires_at', 'updated_at',
            ])
            Notification.objects.create(
                club=membership.club,
                user=membership.user,
                title='Pago Webpay aprobado' if approved else 'Pago Webpay rechazado',
                message=(
                    f'Transbank confirmó el pago de {membership.plan.name}; el gimnasio debe aprobar el plan.'
                    if approved else
                    f'Transbank rechazó el pago de {membership.plan.name}. Puedes intentarlo nuevamente.'
                ),
                notification_type='ALERT',
                action_url='/store',
            )
        return webpay_frontend_redirect(
            'success' if approved else 'rejected',
            'membership',
            membership.pk,
        )


class MembershipApprovalDatesSerializer(serializers.Serializer):
    starts_on = serializers.DateField()
    expires_on = serializers.DateField()

    def validate(self, attrs):
        if attrs['expires_on'] < attrs['starts_on']:
            raise serializers.ValidationError({'expires_on': 'La fecha de vencimiento debe ser posterior al inicio.'})
        return attrs


class MembershipProofDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        if user_role(request.user) != 'ADMIN' and not request.user.is_superuser:
            raise PermissionDenied('Solo el administrador del club puede revisar comprobantes.')
        queryset = PlanMembership.objects.select_related('club')
        if not request.user.is_superuser:
            queryset = queryset.filter(club_id=request.user.club_id)
        membership = get_object_or_404(queryset, pk=pk)
        if not membership.payment_proof:
            raise ValidationError({'proof': 'Esta solicitud no tiene comprobante.'})
        content_type = mimetypes.guess_type(membership.payment_proof.name)[0] or 'application/octet-stream'
        return FileResponse(
            membership.payment_proof.open('rb'),
            content_type=content_type,
            filename=Path(membership.payment_proof.name).name,
        )
