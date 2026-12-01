from decimal import Decimal, InvalidOperation
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests
from django.conf import settings
from django.http import HttpResponseRedirect
from transbank.error.transbank_error import TransbankError
from transbank.webpay.webpay_plus.transaction import Transaction


class WebpayError(Exception):
    pass


def webpay_frontend_redirect(result, kind, object_id):
    parts = urlsplit(settings.WEBPAY_FRONTEND_RETURN_URL)
    query = dict(parse_qsl(parts.query))
    query.update({
        'webpay_result': result,
        'webpay_kind': kind,
        'payment_id': str(object_id),
    })
    return HttpResponseRedirect(urlunsplit((
        parts.scheme,
        parts.netloc,
        parts.path,
        urlencode(query),
        parts.fragment,
    )))


def webpay_is_available():
    if settings.TRANSBANK_WEBPAY_ENV == 'integration':
        return bool(settings.TRANSBANK_COMMERCE_CODE) == bool(settings.TRANSBANK_API_KEY)
    if settings.TRANSBANK_WEBPAY_ENV != 'production':
        return False
    return (
        bool(settings.TRANSBANK_COMMERCE_CODE)
        and bool(settings.TRANSBANK_API_KEY)
        and settings.WEBPAY_BACKEND_BASE_URL.startswith('https://')
        and settings.WEBPAY_FRONTEND_RETURN_URL.startswith('https://')
    )


def _transaction():
    if not webpay_is_available():
        raise WebpayError('Webpay no está configurado. Define las credenciales de Transbank.')
    transaction = Transaction()
    if settings.TRANSBANK_WEBPAY_ENV == 'production':
        return transaction.configure_for_production(
            settings.TRANSBANK_COMMERCE_CODE,
            settings.TRANSBANK_API_KEY,
        )
    if settings.TRANSBANK_COMMERCE_CODE and settings.TRANSBANK_API_KEY:
        return transaction.configure_for_integration(
            settings.TRANSBANK_COMMERCE_CODE,
            settings.TRANSBANK_API_KEY,
        )
    return transaction


def create_webpay_transaction(buy_order, session_id, amount, return_url):
    try:
        response = _transaction().create(buy_order, session_id, float(amount), return_url)
    except (TransbankError, requests.RequestException) as error:
        raise WebpayError('Transbank no pudo iniciar el pago.') from error

    token = response.get('token')
    url = response.get('url')
    if (
        not isinstance(token, str)
        or not token.strip()
        or not isinstance(url, str)
        or not url.strip()
    ):
        raise WebpayError('Transbank devolvió una respuesta de checkout incompleta.')
    return {'token': token.strip(), 'url': url.strip()}


def commit_webpay_transaction(token):
    try:
        return _transaction().commit(token)
    except (TransbankError, requests.RequestException) as error:
        raise WebpayError('Transbank no pudo confirmar el pago.') from error


def is_matching_webpay_response(response, buy_order, amount):
    if not isinstance(response, dict):
        return False
    try:
        response_amount = Decimal(str(response.get('amount')))
    except (InvalidOperation, TypeError, ValueError):
        return False
    return (
        response.get('buy_order') == buy_order
        and response_amount == Decimal(str(amount))
    )


def is_approved_webpay_response(response, buy_order, amount):
    if not is_matching_webpay_response(response, buy_order, amount):
        return False
    try:
        response_code = int(response.get('response_code'))
    except (TypeError, ValueError):
        return False
    return response.get('status') == 'AUTHORIZED' and response_code == 0
