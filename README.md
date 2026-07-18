# Scan2Print

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.0.6.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Permanent QR uploads from phones

Each print center receives one signed, permanent QR link at registration, such
as `https://scan2print.com/s/PRT-000001?...`. It must be generated against the
final public HTTPS domain: a QR already printed in a shop is deliberately never
regenerated, expired, or replaced. Set `PUBLIC_APP_URL=https://scan2print.com`
before registering centers in production, and route both `/api` and
`/socket.io` to the backend on that same domain.

For local testing only, start the API and LAN-enabled frontend:

```bash
npm run start:backend
npm run start:network
```

For a phone using mobile data rather than the same Wi-Fi, expose the app through
a public HTTPS endpoint (for example a temporary Cloudflare Tunnel) *before*
registering the test print center. Do not use a temporary tunnel URL for a QR
that will be printed permanently.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
