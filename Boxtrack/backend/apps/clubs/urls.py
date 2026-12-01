from django.urls import path

from apps.clubs.views import (
    ClubDetailView,
    ClubListView,
    ClubPendingListView,
    ClubVerificationDocumentUploadView,
    ClubVerificationUpdateView,
)
from apps.clubs.plan_views import (
    ClubBrandSettingsView, ClubPublicationView, PlanDetailView, PlanListCreateView,
    PublicSiteSettingsView,
)
from apps.clubs.membership_views import (
    AthleteMembershipRequestView, AthleteMembershipView, ClubMembershipListView,
    CurrentMembershipView, MembershipCancelView, MembershipProofDownloadView,
    MembershipReviewView, MembershipWebpayCheckoutView, MembershipWebpayReturnView,
)

urlpatterns = [
    path('', ClubListView.as_view(), name='club-list'),
    path('pending/', ClubPendingListView.as_view(), name='club-pending-list'),
    path('memberships/', ClubMembershipListView.as_view(), name='club-memberships'),
    path('memberships/current/', CurrentMembershipView.as_view(), name='current-membership'),
    path('memberships/mine/', AthleteMembershipView.as_view(), name='athlete-membership'),
    path('memberships/request/', AthleteMembershipRequestView.as_view(), name='athlete-membership-request'),
    path('memberships/cancel/', MembershipCancelView.as_view(), name='athlete-membership-cancel'),
    path('memberships/<int:pk>/webpay/checkout/', MembershipWebpayCheckoutView.as_view(), name='membership-webpay-checkout'),
    path('memberships/<int:pk>/webpay/return/', MembershipWebpayReturnView.as_view(), name='membership-webpay-return'),
    path('memberships/<int:pk>/review/', MembershipReviewView.as_view(), name='membership-review'),
    path('memberships/<int:pk>/proof/', MembershipProofDownloadView.as_view(), name='membership-proof'),
    path('plans/', PlanListCreateView.as_view(), name='club-plans'),
    path('plans/<int:pk>/', PlanDetailView.as_view(), name='club-plan-detail'),
    path('publication/', ClubPublicationView.as_view(), name='club-publication'),
    path('brand/', ClubBrandSettingsView.as_view(), name='club-brand-settings'),
    path('site-showcase/', PublicSiteSettingsView.as_view(), name='site-showcase-settings'),
    path('<int:pk>/', ClubDetailView.as_view(), name='club-detail'),
    path('<int:pk>/review/', ClubVerificationUpdateView.as_view(), name='club-review'),
    path('<int:pk>/document/', ClubVerificationDocumentUploadView.as_view(), name='club-verification-document'),
]
