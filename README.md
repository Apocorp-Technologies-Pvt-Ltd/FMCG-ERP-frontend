# erp44 Sales & Logistics — web app (frontend)

The web app of ApoCorp erp44 Sales & Logistics (the soft-serve mix client's ERP): React 19 + Vite 7, no UI library.
The API it talks to is the other repository, **FMCG-ERP-backend**.

## Folders

Clone both repositories side by side, named `frontend` and `backend` (the backend's automated browser test builds this
web app from `../frontend`):

```powershell
git clone https://github.com/Apocorptech/FMCG-ERP-frontend.git frontend
git clone https://github.com/Apocorptech/FMCG-ERP-backend.git backend
```

## Run it on a PC

The backend must be running first (see its README). Then, in this folder:

```powershell
npm install
npm run dev
```

Vite passes `/api` on to the backend at `http://127.0.0.1:8014` (or the address in the `SS_BACKEND_URL` environment
variable). Lint: `npm run lint`.

## Build for the server

`npm run build` writes `dist/`. It needs `VITE_API_URL` (the backend's https address, no `/api` at the end) in
`.env.production` or as an environment variable, and writes a strict Content-Security-Policy into `index.html`; the
build stops if the address is missing.

## Deploying

Live on **Vercel** at https://fmcg.apocorptech.com (production = the `main` branch). `vercel.json` sends every page
address to `index.html`, so opening or refreshing a page such as `/orders` works; it also keeps the hashed files in
`assets/` cached for a year and adds the security headers. The build needs `VITE_API_URL` in Vercel → Settings →
Environment Variables (the Azure API address).

For AWS instead: `.github/workflows/deploy-frontend.yml` lints, builds and uploads to S3 + CloudFront on every push to
**main** only (pushes to other branches deploy nothing). One-time setup: "erp44 Sales & Logistics - AWS Handover.docx".

## Branches

`furqan` and `hanif`: one working branch each. Changes reach `main` (and so the live site) through a pull request.
