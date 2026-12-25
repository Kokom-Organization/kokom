#!/bin/sh
# Development emulator only. Rerunning updates CORS without deleting objects.
set -eu
set -f
: "${AWS_ENDPOINT_URL:=http://floci:4566}"
: "${AWS_REGION:=us-east-1}"
: "${S3_BUCKET:=kokom-photos}"
: "${S3_CORS_ORIGINS:=http://localhost:5173,http://127.0.0.1:5173}"
export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION" AWS_PAGER=''
case "$AWS_ENDPOINT_URL" in http://floci:4566) ;; *) echo 'Init is restricted to the local Floci service' >&2; exit 1 ;; esac
aws_local() { aws --endpoint-url "$AWS_ENDPOINT_URL" "$@"; }
if ! aws_local s3api head-bucket --bucket "$S3_BUCKET" >/dev/null 2>&1; then
    if [ "$AWS_REGION" = us-east-1 ]; then
        aws_local s3api create-bucket --bucket "$S3_BUCKET" >/dev/null
    else
        aws_local s3api create-bucket --bucket "$S3_BUCKET" --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null
    fi
fi
# New S3 buckets use BucketOwnerEnforced and reject ACL operations. Keep that
# default and enforce privacy with Block Public Access rather than enabling ACLs.
aws_local s3api put-public-access-block --bucket "$S3_BUCKET" --public-access-block-configuration \
    'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'
case ",$S3_CORS_ORIGINS," in *,,*) echo 'Empty CORS origin' >&2; exit 1 ;; esac
origins=''
old_ifs=$IFS
IFS=,
for origin in $S3_CORS_ORIGINS; do
    printf '%s' "$origin" | grep -Eq '^https?://[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?$' || { echo 'CORS requires exact HTTP(S) origins' >&2; exit 1; }
    origins="$origins${origins:+,}\"$origin\""
done
IFS=$old_ifs
[ -n "$origins" ] || { echo 'At least one CORS origin is required' >&2; exit 1; }
aws_local s3api put-bucket-cors --bucket "$S3_BUCKET" --cors-configuration \
    "{\"CORSRules\":[{\"AllowedOrigins\":[$origins],\"AllowedMethods\":[\"GET\",\"PUT\",\"HEAD\"],\"AllowedHeaders\":[\"*\"],\"ExposeHeaders\":[\"ETag\",\"x-amz-request-id\"],\"MaxAgeSeconds\":300}]}"
echo 'Private photo bucket and browser CORS initialized.'
