# Security architecture: Acme Shop

## Trust boundaries
Browser → API (HTTPS) → PostgreSQL (private network). No outside system holds customer data.

## Authentication
Email and password; sessions in an HTTP-only cookie, 8 hours.

## Authorisation
Customers see their own orders; admins see all. Checked in the API on every request.

## Data protection
Customer emails are personal data: encrypted at rest, deleted 2 years after the last order.
