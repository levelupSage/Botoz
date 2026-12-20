# BOTOZ — Footwear B2B Suite

Angular 20 frontend for BOTOZ footwear B2B operations. The app is API-only and uses `https://botoz.onrender.com` by default.

## Run locally

```bash
npm install
npm start
```

Sign in with an account provisioned by the API. The backend must allow CORS for `http://localhost:4200`.

## Production build

```bash
npm run build
docker build -t botoz-app .
docker run --rm -p 8080:80 botoz-app
```

Open `http://localhost:8080`. Nginx serves the Angular production build with client-side route fallback.

## API integration

- Login, bearer authorization and one-time token refresh/retry
- Brands, logos, products, product photos and packing groups
- Customers, stations and staff accounts
- Customer/staff order creation and API-generated order numbers
- Catalogue data and browser PDF printing

The API URL is configured in `src/environments/environment.ts`. `ApiDataService` is the only runtime data provider.

## Known backend gaps

- Swagger does not expose an order-status update endpoint.
- The authenticated user response does not clearly expose a customer ID; customer login currently assumes the user ID is the customer ID.
- The order API requires `adminRatePerPair`; the UI sends `0` when no admin rate is entered.

## Structure

```text
src/app/
  core/data/          API data adapter and contract
  core/interceptors/  Bearer token + refresh handling
  core/models/        UI domain types and enums
  core/services/      Session, catalogue, basket, order and app state
  core/guards/        Authentication and role-aware route guards
  features/           Standalone feature pages
  layout/shell/       Authenticated navigation and routed content
```
