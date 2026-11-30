from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.athletes.models import Athlete
from apps.attendance.models import Attendance
from apps.clubs.models import Club, PlanMembership
from apps.common.permissions import StaffWritePermission
from apps.groups.models import Group
from apps.trainings.models import Training

MONTH_LABELS = (
    'ene', 'feb', 'mar', 'abr', 'may', 'jun',
    'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
)


def _bucket_start(day, period):
    if period <= 30:
        return day
    if period <= 90:
        return day - timedelta(days=day.weekday())
    return day.replace(day=1)


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated, StaffWritePermission])
def dashboard_summary(request):
    user = request.user
    today = timezone.localdate()
    period = request.query_params.get('period', '30')
    if period not in {'7', '30', '90', '365'}:
        raise ValidationError({'period': 'Selecciona un período de 7, 30, 90 o 365 días.'})
    period = int(period)
    start_date = today - timedelta(days=period - 1)

    clubs = Club.objects.all()
    if user.is_superuser:
        club_status = request.query_params.get('club_status', '')
        if club_status and club_status not in {'PENDING', 'APPROVED', 'REJECTED'}:
            raise ValidationError({'club_status': 'Selecciona un estado de gimnasio válido.'})
        if club_status:
            clubs = clubs.filter(verification_status=club_status)
        club_id = request.query_params.get('club_id', '')
        if club_id:
            try:
                club_id = int(club_id)
            except ValueError:
                raise ValidationError({'club_id': 'Selecciona un gimnasio válido.'})
            if not clubs.filter(pk=club_id).exists():
                raise ValidationError({'club_id': 'El gimnasio seleccionado no está disponible con esos filtros.'})
            clubs = clubs.filter(pk=club_id)
    elif user.club_id:
        clubs = clubs.filter(pk=user.club_id)
    else:
        clubs = clubs.none()

    club_ids = list(clubs.values_list('id', flat=True))
    athletes = Athlete.objects.filter(club_id__in=club_ids)
    trainings = Training.objects.filter(club_id__in=club_ids)
    attendance = Attendance.objects.filter(club_id__in=club_ids)
    memberships = PlanMembership.objects.filter(club_id__in=club_ids)
    period_attendance = attendance.filter(registered_at__date__gte=start_date, registered_at__date__lte=today)

    attendance_by_status = {
        row['status']: row['count']
        for row in period_attendance.values('status').annotate(count=Count('id'))
    }
    daily_attendance = period_attendance.values('registered_at__date').annotate(count=Count('id'))
    attendance_by_bucket = {}
    for row in daily_attendance:
        day = row['registered_at__date']
        bucket = _bucket_start(day, period)
        attendance_by_bucket[bucket] = attendance_by_bucket.get(bucket, 0) + row['count']

    bucket = _bucket_start(start_date, period)
    trend = []
    while bucket <= today:
        label = f'{bucket.day:02d}/{bucket.month:02d}' if period <= 90 else f'{MONTH_LABELS[bucket.month - 1]} {bucket.year}'
        trend.append({
            'date': bucket.isoformat(),
            'label': label,
            'attendance': attendance_by_bucket.get(bucket, 0),
        })
        if period <= 30:
            bucket += timedelta(days=1)
        elif period <= 90:
            bucket += timedelta(days=7)
        else:
            next_month = (bucket.replace(day=28) + timedelta(days=4)).replace(day=1)
            bucket = next_month

    membership_statuses = ('PENDING', 'ACTIVE', 'SCHEDULED', 'EXPIRED', 'REJECTED')
    membership_counts = {
        row['status']: row['count']
        for row in memberships.values('status').annotate(count=Count('id'))
    }
    clubs_by_status = {
        row['verification_status']: row['count']
        for row in clubs.values('verification_status').annotate(count=Count('id'))
    }
    club_breakdown = []
    if user.is_superuser and not request.query_params.get('club_id'):
        athlete_counts = {
            row['club_id']: row['count']
            for row in athletes.values('club_id').annotate(count=Count('id', filter=Q(status='ACTIVE')))
        }
        training_counts = {
            row['club_id']: row['count']
            for row in trainings.filter(scheduled_date__gte=start_date, scheduled_date__lte=today)
            .values('club_id').annotate(count=Count('id'))
        }
        attendance_counts = {
            row['club_id']: row['count']
            for row in period_attendance.values('club_id').annotate(count=Count('id'))
        }
        club_breakdown = [
            {
                'id': club.id,
                'name': club.name,
                'active_athletes': athlete_counts.get(club.id, 0),
                'trainings': training_counts.get(club.id, 0),
                'attendance': attendance_counts.get(club.id, 0),
            }
            for club in clubs.order_by('name')
        ]

    active_athletes = athletes.filter(status='ACTIVE').count()
    trainings_in_period = trainings.filter(scheduled_date__gte=start_date, scheduled_date__lte=today)
    attendance_total = sum(attendance_by_status.values())
    present_count = attendance_by_status.get('PRESENT', 0)
    return Response({
        'scope': 'GLOBAL' if user.is_superuser else 'CLUB',
        'period_days': period,
        'selected_club_id': int(request.query_params['club_id']) if user.is_superuser and request.query_params.get('club_id') else None,
        'clubs_total': clubs.count() if user.is_superuser else None,
        'clubs_active': clubs.filter(is_active=True).count() if user.is_superuser else None,
        'clubs_by_status': [
            {'status': status, 'count': clubs_by_status.get(status, 0)}
            for status in ('APPROVED', 'PENDING', 'REJECTED')
        ] if user.is_superuser else [],
        'athletes_total': athletes.count(),
        'athletes_active': active_athletes,
        'trainings_total': trainings_in_period.count(),
        'trainings_scheduled': trainings.filter(status='SCHEDULED').count(),
        'attendance_records': attendance_total,
        'attendance_rate': round(present_count * 100 / attendance_total) if attendance_total else 0,
        'attendance_by_status': [
            {'status': status, 'count': attendance_by_status.get(status, 0)}
            for status in ('PRESENT', 'ABSENT', 'LATE', 'JUSTIFIED')
        ],
        'attendance_trend': trend,
        'memberships_by_status': [
            {'status': status, 'count': membership_counts.get(status, 0)}
            for status in membership_statuses
        ],
        'memberships_pending': membership_counts.get('PENDING', 0),
        'groups_total': Group.objects.filter(club_id__in=club_ids).count(),
        'groups_active': Group.objects.filter(club_id__in=club_ids, is_active=True).count(),
        'club_breakdown': club_breakdown,
    })
