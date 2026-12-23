FROM php:8.4.27-apache

RUN apt-get update && apt-get install -y --no-install-recommends \
        libpng-dev \
        libjpeg62-turbo-dev \
        libwebp-dev \
        libfreetype6-dev \
        libicu-dev \
        libonig-dev \
        libzip-dev \
    && docker-php-ext-configure gd \
        --with-jpeg \
        --with-webp \
        --with-freetype \
    && docker-php-ext-install \
        pdo_mysql \
        gd \
        intl \
        mbstring \
        opcache \
        zip \
    && a2enmod rewrite headers \
    && rm -rf /var/lib/apt/lists/* \
    && printf "expose_php = Off\nsession.use_strict_mode = 1\n" > /usr/local/etc/php/conf.d/alteredcore.ini

COPY docker/apache.conf /etc/apache2/sites-available/000-default.conf
COPY docker/php-runtime.ini /usr/local/etc/php/conf.d/99-alteredcore-runtime.ini

# Entrypoint applies pending DB migrations (sql/migrate.php) then runs Apache.
# Lives outside /var/www/html so the dev/compose source bind-mount doesn't shadow it.
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS -o /dev/null http://127.0.0.1/pages/index || exit 1
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
