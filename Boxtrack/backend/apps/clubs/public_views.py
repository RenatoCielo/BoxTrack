from datetime import date, timedelta

from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.clubs.models import Club, Plan, PublicSiteSettings
from apps.clubs.serializers import PublicClubDetailSerializer, PublicClubListSerializer
from apps.competitions.models import FightAgreement, FightBout
from apps.trainings.models import Training
from apps.trainings.views import ensure_upcoming_weekly_trainings


class PublicClubUpdateSerializer(serializers.ModelSerializer):
    update_type = serializers.SerializerMethodField()

    class Meta:
        model = Club
        fields = ['id', 'name', 'logo', 'description', 'created_at', 'updated_at', 'update_type']

    def get_update_type(self, club):
        return 'NEW' if abs((club.updated_at - club.created_at).total_seconds()) < 2 else 'UPDATED'


class PublicFightHighlightSerializer(serializers.ModelSerializer):
    proposing_club_name = serializers.CharField(source='proposing_club.name', read_only=True)
    opponent_club_name = serializers.CharField(source='opponent_club.name', read_only=True)
    confirmed_bouts = serializers.SerializerMethodField()

    class Meta:
        model = FightAgreement
        fields = [
            'id', 'proposing_club_name', 'opponent_club_name',
            'planned_date', 'location', 'confirmed_bouts',
        ]

    def get_confirmed_bouts(self, agreement):
        return [
            {'id': bout.pk, 'category': bout.home_athlete.category or bout.away_athlete.category}
            for bout in agreement.bouts.all()
            if bout.home_athlete_id and bout.away_athlete_id
        ]


class PublicClubListView(generics.ListAPIView):
    serializer_class = PublicClubListSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        return Club.objects.filter(
            verification_status='APPROVED',
            is_public=True,
            is_active=True,
        ).order_by('name')


class PublicClubDetailView(generics.RetrieveAPIView):
    serializer_class = PublicClubDetailSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        active_plans = Plan.objects.filter(is_active=True).order_by('sort_order', 'id')
        return Club.objects.filter(
            verification_status='APPROVED',
            is_public=True,
            is_active=True,
        ).prefetch_related(
            Prefetch('plans', queryset=active_plans, to_attr='active_public_plans')
        )


class PublicClubScheduleView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, club_id):
        club = get_object_or_404(
            Club,
            pk=club_id,
            verification_status='APPROVED',
            is_public=True,
            is_active=True,
        )
        start_value = request.query_params.get('start')
        end_value = request.query_params.get('end')
        try:
            start_date = date.fromisoformat(start_value) if start_value else timezone.localdate()
            end_date = date.fromisoformat(end_value) if end_value else start_date + timedelta(days=6)
        except (TypeError, ValueError):
            raise ValidationError({'date': 'Usa fechas válidas con formato YYYY-MM-DD.'})
        if end_date < start_date:
            raise ValidationError({'end': 'La fecha final debe ser posterior a la inicial.'})
        if (end_date - start_date).days > 30:
            raise ValidationError({'date': 'La agenda pública permite consultar hasta 31 días a la vez.'})

        ensure_upcoming_weekly_trainings(club.id)
        trainings = Training.objects.filter(
            club=club,
            status='SCHEDULED',
            scheduled_date__range=(start_date, end_date),
        ).annotate(
            reserved_count=Count('reservations', filter=Q(reservations__status='RESERVED'))
        ).order_by('scheduled_date', 'start_time', 'id')
        return Response([{
            'id': training.id,
            'title': training.title,
            'activity_type': training.activity_type,
            'activity_label': training.get_activity_type_display(),
            'scheduled_date': training.scheduled_date,
            'start_time': training.start_time,
            'duration_minutes': training.duration_minutes,
            'capacity': training.capacity,
            'reserved_count': training.reserved_count,
        } for training in trainings])


class PublicSiteOverviewView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        clubs = Club.objects.filter(
            verification_status='APPROVED',
            is_public=True,
            is_active=True,
        ).order_by('-updated_at', '-id')[:6]
        confirmed_bouts = FightBout.objects.filter(
            status='CONFIRMED',
            home_athlete__isnull=False,
            away_athlete__isnull=False,
        ).select_related('home_athlete', 'away_athlete')
        agreements = FightAgreement.objects.filter(
            status='CONFIRMED',
            planned_date__gte=timezone.localdate(),
            proposing_club__verification_status='APPROVED',
            proposing_club__is_public=True,
            proposing_club__is_active=True,
            opponent_club__verification_status='APPROVED',
            opponent_club__is_public=True,
            opponent_club__is_active=True,
        ).filter(bouts__status='CONFIRMED').distinct().select_related(
            'proposing_club', 'opponent_club'
        ).prefetch_related(
            Prefetch('bouts', queryset=confirmed_bouts)
        ).order_by('planned_date', 'id')[:5]
        settings = PublicSiteSettings.objects.first()
        promotion_image = None
        if settings and settings.promotion_image:
            promotion_image = request.build_absolute_uri(settings.promotion_image.url)
        return Response({
            'promotion': {
                'headline': settings.headline if settings and settings.headline else 'Próximos combates',
                'intro': settings.intro if settings and settings.intro else 'Encuentros confirmados por gimnasios de nuestra comunidad.',
                'image': promotion_image,
            },
            'club_updates': PublicClubUpdateSerializer(clubs, many=True, context={'request': request}).data,
            'featured_fights': PublicFightHighlightSerializer(
                agreements, many=True, context={'request': request}
            ).data,
        })
