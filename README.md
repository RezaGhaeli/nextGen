# nextGen: a Next.js app generator

**Live app:** https://rezaghaeli.github.io/nextGen/

Describe a model (its name and attributes) and nextGen writes a complete, ready-to-run **Next.js (App Router)**
project for it: a REST API with **MongoDB** and **Mongoose 9**, admin pages with **server actions**, and every file
already in the folder it belongs in. Everything runs in your browser; nothing you type is sent anywhere.

It is the Next.js companion of [apiGen](https://rezaghaeli.github.io/apiGen/), which does the same job for Express.

## What you get

A folder (download it as a `.zip`, or copy the files one by one). For a model `Product`, in JavaScript:

```
product-app/
├── app/
│   ├── api/
│   │   └── products/
│   │       ├── [id]/
│   │       │   └── route.js        GET · PUT · DELETE one   ->  /api/products/[id]
│   │       └── route.js            GET list · POST create   ->  /api/products
│   ├── products/
│   │   ├── page.jsx                the admin page /products (Server Component)
│   │   ├── ProductForm.jsx         the add form (Client Component)
│   │   ├── actions.js              server actions: create and delete
│   │   └── products.module.css     styles for this page only
│   ├── layout.jsx                  <html>, <body>, the nav bar
│   ├── page.jsx                    the home page /
│   └── globals.css
├── lib/
│   ├── mongodb.js                  one cached MongoDB connection
│   └── api-errors.js               JSON errors: 400, 404, 409, 500
├── models/
│   └── Product.js                  the Mongoose schema and model
├── package.json                    next, react, mongoose; dev / build / start
├── next.config.mjs
├── jsconfig.json                   makes @/ mean the project folder
├── .env.local                      your connection string (not committed)
├── .env.example
├── .gitignore
└── README.md                       how to run it, the endpoints, where every file goes and why
```

The generated API:

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/products` | 200 + every product | |
| GET | `/api/products/[id]` | 200 + the product | 404 not found, 400 invalid id |
| POST | `/api/products` | 201 + the saved product | 400 invalid data, 409 duplicate (unique fields) |
| PUT | `/api/products/[id]` | 200 + the updated product (send only the fields to change) | 404, 400 |
| DELETE | `/api/products/[id]` | 204 | 404, 400 |

Errors are JSON: `{ "error": { "message": "..." } }`, the same as apiGen.

### Options

- **Language:** JavaScript (`.js` / `.jsx`) or TypeScript (`.ts` / `.tsx`, strict, with a `types/` file).
- **Admin pages:** a list page with an add form and Delete buttons, using server actions and `useActionState`.
  Turn it off for an API-only project.
- **Timestamps:** `createdAt` / `updatedAt`; lists show the newest first.
- **Validate with Zod:** off, the Mongoose schema checks the data (as in apiGen); on, Zod rules in
  `lib/validation/` are shared by the API and the form (`.partial()` for PUT).
- **`src/` folder:** puts `app/`, `lib/` and `models/` inside `src/`.
- **Unique** attributes: a duplicate answers 409 (API) or a clear message (form).

## How to use it

1. Open the app and enter a **model name** (singular, e.g. `Product`). The plural, used for the URL, the folder
   names and the collection name, is filled in for you.
2. Choose the database: **MongoDB Atlas** (database user, password, cluster address, database name), a **local**
   MongoDB, or **paste a connection string**.
3. Add the **attributes** (name, type, required, unique) and pick the project options.
4. Press **Generate Next.js Project**, then **Download project (.zip)**. Click any file in the tree to read it:
   the path above it is where it goes.
5. Unzip it, then in that folder: `npm install` and `npm run dev`, and open http://localhost:3000.
   You need Node.js 20.9 or newer.
6. Test it: the page lists eight requests to send in order (method, URL, body, expected status), plus three sample
   JSON bodies to create records.

## Next.js details the generated code handles

- **One cached connection** on `globalThis`: `next dev` re-runs files on every save, and without the cache each save
  would open another connection pool.
- **`mongoose.models.X ?? mongoose.model(...)`**: registering a model twice throws `OverwriteModelError` after a reload.
- **The collection name is fixed** (third argument of `mongoose.model`), so it always matches the URL.
- **`await params`**: since Next.js 15, `params` is a Promise.
- **No error middleware in Next.js**: each route handler catches its errors and calls one `errorResponse()` helper
  (CastError and ValidationError → 400, duplicate key → 409, missing → 404).
- **Plain data for Client Components**: the page turns `ObjectId` and `Date` values into strings.
- **`'use server'` files** export only async functions.
- **`MONGODB_URI` is read when connecting**, not at import time, so `next build` works without the database.

## Run the generator itself

Open `index.html` in a modern browser (keep `nextgen.js` and `nextgen.css` next to it), or serve the folder with
any static server. `NextGen.build(spec)` in `nextgen.js` is a pure function, so it can also be used from Node:
`const NextGen = require('./nextgen.js');`.

## Tested with

Next.js 16.5, React 19.3, Mongoose 9.13 and Zod 4.6, on Node.js 23: all four combinations of JavaScript/TypeScript
and Zod on/off (with and without `src/`, admin pages and timestamps) pass `next build` (strict TypeScript), and the
eight-request test plan, duplicate, bad-JSON and form (server action) checks were run against a local MongoDB.

Created by Reza Ghaeli (https://github.com/RezaGhaeli). Based on the earlier nextGen scaffold-slice prototype.

---

## Support & Donations
If you like this app and enjoy using it, you can donate any amount via:
- **PayPal**: [paypal.me/rezaghaeli](https://paypal.me/rezaghaeli)
- **Buy Me a Coffee**: [buymeacoffee.com/rezaghaeli](https://buymeacoffee.com/rezaghaeli)

Your support encourages me to create more practical apps like this!
