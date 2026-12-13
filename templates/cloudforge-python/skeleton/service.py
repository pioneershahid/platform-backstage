import logging
import os
from time import perf_counter
from urllib.parse import urlsplit

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from flask import Flask, Response, g, request
from opentelemetry.propagate import extract
from opentelemetry.trace import SpanKind, Status, StatusCode
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Histogram, generate_latest

from telemetry import configure_telemetry


def bucket_client():
    endpoint = os.environ.get("FLOCI_ENDPOINT")
    bucket = os.environ.get("FLOCI_BUCKET")
    access_key = os.environ.get("AWS_ACCESS_KEY_ID")
    secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")
    if not all((endpoint, bucket, access_key, secret_key)):
        return None, bucket
    url = urlsplit(endpoint)
    if url.scheme not in ("http", "https") or not url.hostname or url.username:
        raise ValueError("Invalid Floci endpoint configuration")
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name="us-east-1",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        config=Config(
            s3={"addressing_style": "path"},
            connect_timeout=2,
            read_timeout=3,
            retries={"total_max_attempts": 1},
        ),
    ), bucket


def create_app(s3=None, bucket=None):
    name = os.environ.get("SERVICE_NAME", "cloudforge")
    tracer, logger = configure_telemetry(name)
    if s3 is None:
        s3, bucket = bucket_client()

    app = Flask(__name__)
    registry = CollectorRegistry()
    duration = Histogram(
        "http_request_duration_seconds", "HTTP request duration", ["route", "status"], registry=registry,
    )

    @app.get("/")
    def index():
        return {"service": name, "bucket_check": "/bucket"}

    @app.get("/healthz")
    def health():
        return {"status": "ok"}

    @app.get("/bucket")
    def bucket_health():
        if s3 is None:
            return {"status": "bucket_credentials_unavailable"}, 503
        with tracer.start_as_current_span("floci.head_bucket", kind=SpanKind.CLIENT) as span:
            try:
                s3.head_bucket(Bucket=bucket)
            except (ClientError, BotoCoreError) as error:
                span.set_status(Status(StatusCode.ERROR))
                span.set_attribute("error.type", type(error).__name__)
                return {"status": "bucket_unavailable"}, 503
        return {"status": "ready", "bucket": bucket}

    @app.get("/metrics")
    def metrics():
        return Response(generate_latest(registry), content_type=CONTENT_TYPE_LATEST)

    @app.before_request
    def start_request():
        if request.endpoint in {"health", "metrics"}:
            return
        g.started = perf_counter()
        g.route = request.url_rule.rule if request.url_rule else "unmatched"
        g.span = tracer.start_as_current_span(
            request.method + " " + g.route,
            context=extract(request.headers),
            kind=SpanKind.SERVER,
        )
        g.active_span = g.span.__enter__()

    @app.after_request
    def finish_request(response):
        if not hasattr(g, "active_span"):
            return response
        elapsed = perf_counter() - g.started
        duration.labels(g.route, str(response.status_code)).observe(elapsed)
        g.active_span.set_attribute("http.response.status_code", response.status_code)
        if response.status_code >= 500:
            g.active_span.set_status(Status(StatusCode.ERROR))
        context = g.active_span.get_span_context()
        if context.is_valid:
            response.headers["X-Trace-Id"] = f"{context.trace_id:032x}"
        logger.log(
            logging.ERROR if response.status_code >= 500 else logging.INFO,
            "%s %s %d", request.method, g.route, response.status_code,
            extra={"http_route": g.route, "http_status_code": response.status_code},
        )
        return response

    @app.teardown_request
    def end_request(error):
        if hasattr(g, "span"):
            if error is not None:
                g.span.__exit__(type(error), error, error.__traceback__)
            else:
                g.span.__exit__(None, None, None)

    return app
