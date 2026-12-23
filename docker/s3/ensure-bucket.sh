#!/bin/sh
# Private bucket'ı bir kez oluşturur. Anonim erişim tanımlanmaz.
set -eu
curl -fsS -o /dev/null http://127.0.0.1:8333/healthz
if ! echo 's3.bucket.list' | weed shell 2>/dev/null | grep -qw -- "$S3_BUCKET"; then
  echo "s3.bucket.create -name $S3_BUCKET" | weed shell
  echo 's3.bucket.list' | weed shell 2>/dev/null | grep -qw -- "$S3_BUCKET"
fi
