from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('store', '0011_alter_order_payment_method'),
    ]

    operations = [
        migrations.AddField(
            model_name='order',
            name='webpay_session_id',
            field=models.CharField(blank=True, db_column='id_sesion_webpay', max_length=61),
        ),
    ]
