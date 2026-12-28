# PostgreSQL + pgBackRest. Aynı görüntü hem sunucuyu hem yedek görevini çalıştırır: sürümler ayrışamaz.
FROM postgres:17-alpine
# Hazır görüntüdeki gosu, açıkları olan eski bir Go sürümüyle derlenmiş; aynı işi su-exec yapar.
RUN apk upgrade --no-cache && apk add --no-cache pgbackrest su-exec \
  && rm /usr/local/bin/gosu && ln -s /sbin/su-exec /usr/bin/gosu \
  && mkdir -p /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest /etc/pgbackrest \
  && chown -R postgres:postgres /var/lib/pgbackrest /var/log/pgbackrest /var/spool/pgbackrest
COPY docker/backup/backup-loop.sh docker/backup/restore.sh /usr/local/bin/
RUN chmod 755 /usr/local/bin/backup-loop.sh /usr/local/bin/restore.sh
