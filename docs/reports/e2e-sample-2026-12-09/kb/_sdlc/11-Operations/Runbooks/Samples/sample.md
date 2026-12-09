# Runbook: order list is slow

## When to use it
Alert "orders p95 > 2 s" for 10 minutes.

## Before you start
Read access to the production database dashboard; post in #shop-ops.

## Steps
1. Open the database dashboard — check: active connections below 80.
2. If connections are near the limit, restart the API service — check: p95 drops within 5 minutes.

## If it does not work
Page the API on-call engineer.
