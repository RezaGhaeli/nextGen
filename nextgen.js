/*
   nextGen: generates a complete, ready-to-run Next.js (App Router) project with a MongoDB/Mongoose CRUD API
   and admin pages, from a model you describe. The companion of apiGen (https://rezaghaeli.github.io/apiGen/).
   NextGen.build(spec) is a pure function (no DOM): it returns { files, errors, ... }, so it can be tested in Node too.
   The UI code at the bottom only runs in a browser.
   Created by Reza Ghaeli (https://github.com/RezaGhaeli).
*/
const NextGen = (() => {
  const JS_RESERVED = new Set(('break case catch class const continue debugger default delete do else enum export extends false finally for ' +
    'function if import in instanceof let new null return super switch this throw true try typeof var void while with yield ' +
    'await static implements interface package private protected public arguments eval undefined NaN Infinity').split(' '));
  /* local names the generated route handlers and actions already use */
  const TAKEN = new Set('request params id body data parsed err error formData mongoose item items field next response'.split(' '));
  const GLOBALS = new Set(('Error Object Array String Number Boolean Date Promise JSON Math Map Set WeakMap WeakSet Symbol RegExp Function ' +
    'Reflect Proxy Intl BigInt Buffer URL Schema Model Response Request Headers FormData NextResponse NextRequest Link React Home Page Layout').split(' '));
  const SYSTEM_FIELDS = new Set(['_id', 'id', '__v']);
  const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
  const TYPES = ['String', 'Number', 'Boolean', 'Date'];

  /* English plurals, used for the URL path AND the collection name (passed to mongoose.model so they always match) */
  const IRREGULAR = { person: 'people', child: 'children', man: 'men', woman: 'women', mouse: 'mice', goose: 'geese', tooth: 'teeth',
    foot: 'feet', datum: 'data', ox: 'oxen', criterion: 'criteria', analysis: 'analyses', thesis: 'theses', crisis: 'crises', index: 'indexes' };
  const SAME = new Set(['series', 'species', 'news', 'fish', 'sheep', 'deer', 'equipment', 'information', 'rice', 'money', 'feedback', 'data']);
  const F_TO_VES = new Set(['leaf', 'knife', 'wolf', 'life', 'wife', 'half', 'shelf', 'loaf', 'thief', 'calf', 'elf', 'self']);
  const O_TO_OES = new Set(['hero', 'potato', 'tomato', 'echo', 'veto', 'torpedo']);
  function pluralize(word) {
    const w = String(word);
    const lower = w.toLowerCase();
    const keep = s => w === lower ? s : w[0] + s.slice(1);   // keep a leading capital
    if (SAME.has(lower)) return w;
    if (IRREGULAR[lower]) return keep(IRREGULAR[lower]);
    if (F_TO_VES.has(lower)) return keep(lower.replace(/fe?$/, 'ves'));
    if (O_TO_OES.has(lower)) return w + 'es';
    if (/quiz$/i.test(w)) return w + 'zes';
    if (/[^aeiou]y$/i.test(w)) return w.slice(0, -1) + 'ies';
    if (/(s|x|z|ch|sh)$/i.test(w)) return w + 'es';
    return w + 's';
  }

  const pascal = s => String(s).trim().replace(/[^A-Za-z0-9]+(.)?/g, (m, c) => (c ? c.toUpperCase() : '')).replace(/^./, c => c.toUpperCase());
  const camel = s => { const p = pascal(s); return p.charAt(0).toLowerCase() + p.slice(1); };
  const kebab = s => String(s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";   // a safe single-quoted JS string
  const words = s => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');                            // "OrderItem" -> "Order Item"
  const label = n => words(n).replace(/^./, c => c.toUpperCase());                         // "unitPrice" -> "Unit Price"
  const lines = arr => arr.filter(l => l !== null && l !== undefined).join('\n');

  /* the connection string that goes in .env.local (never in the code) */
  function connectionString(c) {
    const db = (c.database || '').trim();
    if (c.mode === 'uri') return (c.uri || '').trim();
    if (c.mode === 'local') return 'mongodb://127.0.0.1:27017/' + db;
    const host = (c.host || '').trim().replace(/^mongodb(\+srv)?:\/\//i, '').replace(/^[^@/]*@/, '').replace(/[/?].*$/, '');
    return 'mongodb+srv://' + encodeURIComponent((c.user || '').trim()) + ':' + encodeURIComponent(c.password || '') + '@' + host + '/' + db +
      '?retryWrites=true&w=majority';
  }

  function validate(spec) {
    const errors = [];
    const model = pascal(spec.model || '');
    if (!model) errors.push('Enter a model name: the singular name of one record.');
    else if (!IDENT.test(model) || /^[0-9]/.test(model)) errors.push('The model name must start with a letter and use only letters and numbers.');
    else if (GLOBALS.has(model) || JS_RESERVED.has(model)) errors.push('"' + model + '" is a built-in name: choose another model name.');
    const plural = (spec.plural || '').trim();
    if (plural && !/^[a-z0-9][a-z0-9-]*$/i.test(plural)) errors.push('The plural (used in the URL, the folder names and as the collection name) may only use letters, numbers and dashes.');
    else if (/^api$/i.test(plural)) errors.push('The plural cannot be "api": that folder already holds the API routes.');
    const c = spec.connection || {};
    if (c.mode === 'uri') {
      if (!/^mongodb(\+srv)?:\/\/\S+$/.test((c.uri || '').trim())) errors.push('Paste a connection string that starts with mongodb:// or mongodb+srv://');
    } else {
      if (!/^[A-Za-z0-9_-]{1,63}$/.test((c.database || '').trim())) errors.push('Enter a database name (letters, numbers, - or _).');
      if (c.mode === 'atlas') {
        if (!(c.user || '').trim() || !c.password) errors.push('Enter the database user and password (Atlas › Database Access).');
        if (!/\./.test(c.host || '')) errors.push('Enter your cluster address from Atlas › Connect (it ends in .mongodb.net).');
      }
    }
    const attrs = spec.attributes || [];
    if (!attrs.length) errors.push('Add at least one attribute.');
    const seen = new Set();
    attrs.forEach((a, i) => {
      const n = (a.name || '').trim();
      const where = 'Attribute ' + (i + 1);
      if (!n) errors.push(where + ': enter a name.');
      else if (!IDENT.test(n) || n.includes('$')) errors.push(where + ' "' + n + '": use letters, numbers and _ only, starting with a letter (e.g. firstName).');
      else if (JS_RESERVED.has(n)) errors.push(where + ' "' + n + '" is a JavaScript keyword: choose another name.');
      else if (SYSTEM_FIELDS.has(n) || (spec.timestamps !== false && (n === 'createdAt' || n === 'updatedAt'))) errors.push(where + ' "' + n + '" is added automatically: remove it.');
      else if (seen.has(n)) errors.push(where + ' "' + n + '" is used twice.');
      if (a.type && !TYPES.includes(a.type)) errors.push(where + ': unknown type ' + a.type + '.');
      seen.add(n);
    });
    return errors;
  }

  /* ---------------------------------------------------------------- testing: the requests shown on the page */
  const SAMPLE = { String: '"example"', Number: '1', Boolean: 'true', Date: '"2026-01-31"' };
  function sampleRecords(attrs, Model) {
    return [1, 2, 3].map(i => {
      const o = {};
      attrs.forEach(a => {
        o[a.name] = a.type === 'Number' ? i * 10 : a.type === 'Boolean' ? i % 2 === 1
          : a.type === 'Date' ? '2026-0' + i + '-15'
          : /^(name|title|label)$/i.test(a.name) ? words(Model) + ' ' + i : label(a.name) + ' ' + i;
      });
      return o;
    });
  }
  const sampleValue = (a, updated) => a.type === 'Number' ? (updated ? 43 : 42) : a.type === 'Boolean' ? !updated
    : a.type === 'Date' ? (updated ? '2026-02-28' : '2026-01-31') : (updated ? 'Updated ' : 'Example ') + a.name;
  function testPlan({ Model, base, attrs }) {
    const w = words(Model).toLowerCase();                  // "order item"
    const many = w.replace(/\S+$/, x => pluralize(x));      // "order items"
    const a = (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w;      // "an order item"
    const full = {}; attrs.forEach(x => { full[x.name] = sampleValue(x, false); });
    const first = attrs[0], change = { [first.name]: sampleValue(first, true) };
    const req = attrs.filter(x => x.required);
    const num = attrs.find(x => x.type === 'Number');
    const bad = req.length ? {} : num ? { [num.name]: 'not a number' } : null;
    return [
      { name: 'Create ' + a, method: 'POST', url: base, body: full, expect: 201,
        why: 'Saves a new ' + w + ' and sends it back with its new _id. Copy that _id: the next requests use it.' },
      { name: 'List all ' + many, method: 'GET', url: base, expect: 200, why: 'An array with every ' + w + ', including the one you just created.' },
      { name: 'Get one ' + w, method: 'GET', url: base + '/{{id}}', expect: 200, why: 'Only the ' + w + ' whose _id is in the URL.' },
      { name: 'Update the ' + w, method: 'PUT', url: base + '/{{id}}', body: change, expect: 200,
        why: 'Send only the fields to change: ' + first.name + ' changes, the other fields stay. The reply is the updated ' + w + '.' },
      bad && { name: 'Create with bad data', method: 'POST', url: base, body: bad, expect: 400,
        why: req.length ? 'Required fields are missing, so the data is refused and nothing is saved.' : 'A value of the wrong type is refused.' },
      { name: 'Get with an invalid id', method: 'GET', url: base + '/abc', expect: 400, why: '"abc" is not a 24-character ObjectId (CastError).' },
      { name: 'Delete the ' + w, method: 'DELETE', url: base + '/{{id}}', expect: 204, why: 'Removes it. 204 means: done, no body.' },
      { name: 'Get the deleted ' + w, method: 'GET', url: base + '/{{id}}', expect: 404, why: 'It is gone, so the API answers ' + Model + ' not found.' }
    ].filter(Boolean);
  }

  /* ==================================================================== the generated files */

  function build(spec) {
    const errors = validate(spec);
    if (errors.length) return { errors, files: null };

    const ts = spec.language === 'ts';
    const src = !!spec.srcDir;
    const zod = !!spec.zod;
    const ui = spec.ui !== false;
    const stamps = spec.timestamps !== false;
    const ext = ts ? 'ts' : 'js', jsx = ts ? 'tsx' : 'jsx';
    const T = (typed, plain = '') => ts ? typed : plain;   // a piece of code only TypeScript needs

    const Model = pascal(spec.model);
    const plural = ((spec.plural || '').trim() || pluralize(camel(spec.model))).toLowerCase();
    let one = camel(spec.model), many = camel(plural.replace(/-/g, ' '));
    if (TAKEN.has(one) || JS_RESERVED.has(one) || one === many) one = 'item';
    if (TAKEN.has(many) || JS_RESERVED.has(many) || many === one) many = 'items';
    const aOne = (/^[aeiou]/i.test(Model) ? 'an ' : 'a ') + words(Model).toLowerCase();   // "an order item"
    const human = words(Model).toLowerCase();
    const fileBase = camel(spec.model);           // lib/validation/<fileBase>.js, types/<fileBase>.ts
    const schemaVar = camel(spec.model) + 'Schema';
    const attrs = spec.attributes.map(a => ({ name: a.name.trim(), type: a.type || 'String', required: !!a.required, unique: !!a.unique }));
    const anyUnique = attrs.some(a => a.unique);
    const base = '/api/' + plural;
    const host = 'http://localhost:3000';
    const uri = connectionString(spec.connection || {});
    const conn = spec.connection || {};
    const root = src ? 'src/' : '';
    const appName = words(Model) + ' App';
    const sortBy = stamps ? '{ createdAt: -1 }' : '{ _id: -1 }';

    /* the request body -> only the fields we accept (anything else is ignored) */
    const pickFrom = obj => '{\n' + attrs.map(a => '      ' + a.name + ': ' + obj + '.' + a.name + ',').join('\n') + '\n    }';

    /* -------------------------------------------------------------- lib/mongodb */
    const mongodb = lines([
      "import mongoose from 'mongoose';",
      '',
      '// One shared connection for every route handler, page and server action.',
      '// In development Next.js re-runs modules on every save. Without this cache on',
      '// globalThis, each save would open a new connection pool until MongoDB refuses',
      '// new clients, so the connection (and the promise of it) is remembered here.',
      ts ? 'interface MongooseCache {\n  conn: typeof mongoose | null;\n  promise: Promise<typeof mongoose> | null;\n}\n' : null,
      ts ? 'const globalForMongoose = globalThis as unknown as { mongooseCache?: MongooseCache };\nconst cached: MongooseCache = globalForMongoose.mongooseCache ?? { conn: null, promise: null };\nglobalForMongoose.mongooseCache = cached;'
         : 'const cached = globalThis.mongooseCache ?? { conn: null, promise: null };\nglobalThis.mongooseCache = cached;',
      '',
      'export async function connectToDatabase()' + T(': Promise<typeof mongoose>') + ' {',
      '  if (cached.conn) return cached.conn;',
      '',
      '  // Read the variable here, not at the top of the file: a missing variable at',
      '  // import time would also break `next build` on a machine without .env.local.',
      '  const uri = process.env.MONGODB_URI;',
      '  if (!uri) {',
      "    throw new Error('MONGODB_URI is missing: add it to .env.local, then restart npm run dev.');",
      '  }',
      '',
      '  if (!cached.promise) {',
      '    cached.promise = mongoose.connect(uri);',
      '  }',
      '  try {',
      '    cached.conn = await cached.promise;',
      '  } catch (err) {',
      '    cached.promise = null;   // forget the failed attempt, so the next request tries again',
      '    throw err;',
      '  }',
      '  return cached.conn;',
      '}',
      ''
    ]);

    /* ---------------------------------------------------------- lib/api-errors */
    const apiErrors = lines([
      "import { NextResponse } from 'next/server';",
      '',
      '// Every error the API sends looks the same:  { "error": { "message": "..." } }',
      'export function jsonError(status' + T(': number') + ', message' + T(': string') + ') {',
      '  return NextResponse.json({ error: { message } }, { status });',
      '}',
      '',
      ts ? '/** The parts of a thrown error we look at. */\ntype ApiError = {\n  name?: string;\n  message?: string;\n  status?: number;\n  path?: string;\n  value?: unknown;\n  code?: number;\n  keyValue?: Record<string, unknown>;\n};\n' : null,
      '// Reads the JSON body; a missing or broken body is a 400, not a crash.',
      'export async function readJson(request' + T(': Request') + ')' + T(': Promise<Record<string, unknown>>') + ' {',
      '  let body;',
      '  try {',
      '    body = await request.json();',
      '  } catch {',
      '    body = null;',
      '  }',
      "  if (!body || typeof body !== 'object' || Array.isArray(body)) {",
      "    const err" + T(': ApiError') + " = new Error('Send a JSON object in the body (Content-Type: application/json).');",
      '    err.status = 400;',
      '    throw err;',
      '  }',
      '  return body;',
      '}',
      '',
      '// Turns any thrown error into the right status code. Express has an error',
      '// middleware for this; in Next.js each route handler calls it from its catch.',
      'export function errorResponse(error' + T(': unknown') + ') {',
      '  const err = ' + (ts ? '(error ?? {}) as ApiError' : 'error ?? {}') + ';',
      "  if (err.name === 'CastError') {",
      "    return jsonError(400, 'Invalid ' + err.path + ': ' + String(err.value));   // e.g. an _id that is not an ObjectId",
      '  }',
      "  if (err.name === 'ValidationError') {",
      "    return jsonError(400, err.message ?? 'Invalid data');                     // the schema refused the data",
      '  }',
      '  if (err.code === 11000) {',
      "    return jsonError(409, 'Already exists: ' + JSON.stringify(err.keyValue));   // a unique field is taken",
      '  }',
      '  const status = err.status ?? 500;',
      '  if (status >= 500) console.error(error);',
      "  return jsonError(status, err.message ?? 'Something went wrong');",
      '}',
      ''
    ]);

    /* -------------------------------------------------------------- models/<Model> */
    const schemaLines = attrs.map(a => {
      const opts = ['type: ' + a.type];
      if (a.required) opts.push('required: true');
      if (a.unique) opts.push('unique: true');
      if (a.type === 'String') opts.push('trim: true');
      return '    ' + a.name + ': { ' + opts.join(', ') + ' },';
    }).join('\n');
    const modelFile = lines([
      ts ? "import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';" : "import mongoose, { Schema } from 'mongoose';",
      '',
      '// The schema says what every ' + human + ' document must look like',
      'const ' + schemaVar + ' = new Schema(',
      '  {',
      schemaLines,
      '  }' + (stamps ? ',\n  { timestamps: true }   // adds createdAt and updatedAt' : ''),
      ');',
      '',
      ts ? 'export type ' + Model + 'Doc = InferSchemaType<typeof ' + schemaVar + '>;\n' : null,
      '// mongoose.models is checked first: Next.js re-runs this file after every save,',
      '// and registering the same model twice throws an OverwriteModelError.',
      '// The third argument fixes the collection name: ' + q(plural) + ', the same as the URL.',
      ts ? 'const ' + Model + ' =\n  (mongoose.models.' + Model + ' as Model<' + Model + 'Doc>) ??\n  mongoose.model(' + q(Model) + ', ' + schemaVar + ', ' + q(plural) + ');'
         : 'const ' + Model + ' = mongoose.models.' + Model + ' ?? mongoose.model(' + q(Model) + ', ' + schemaVar + ', ' + q(plural) + ');',
      '',
      'export default ' + Model + ';',
      ''
    ]);

    /* ------------------------------------------------------ lib/validation (Zod) */
    const zodField = a => {
      const msg = a.type === 'Number' ? a.name + ' must be a number' : a.type === 'Boolean' ? a.name + ' must be true or false'
        : a.type === 'Date' ? a.name + ' must be a date' : a.name + ' must be text';
      let e = a.type === 'Number' ? 'z.coerce.number({ error: ' + q(msg) + ' })'
        : a.type === 'Boolean' ? 'z.boolean({ error: ' + q(msg) + ' })'
        : a.type === 'Date' ? 'z.coerce.date({ error: ' + q(msg) + ' })'
        : 'z.string({ error: ' + q(a.required ? a.name + ' is required' : msg) + ' }).trim()' + (a.required ? '.min(1, { error: ' + q(a.name + ' is required') + ' })' : '');
      return e + (a.required ? '' : '.optional()');
    };
    const validation = lines([
      "import { z } from 'zod';",
      '',
      '// One set of rules for the API and the form. Keys not listed here are dropped.',
      'export const ' + one + 'Rules = z.object({',
      attrs.map(a => '  ' + a.name + ': ' + zodField(a) + ',').join('\n'),
      '});',
      '',
      '// For PUT: the same rules, but every field is optional (send only what changes)',
      'export const ' + one + 'UpdateRules = ' + one + 'Rules.partial();',
      '',
      '// "price: price must be a number; name: name is required"',
      'export function describeIssues(issues' + T(': z.core.$ZodIssue[]') + ') {',
      "  return issues.map((issue) => issue.path.join('.') + ': ' + issue.message).join('; ');",
      '}',
      ''
    ]);

    /* ------------------------------------------------------------------ types */
    const tsRow = a => a.type === 'Number' ? 'number' : a.type === 'Boolean' ? 'boolean' : 'string';
    const typesFile = lines([
      '// A ' + human + ' as the pages receive it: plain JSON, so _id and dates are strings.',
      'export interface ' + Model + 'Row {',
      '  _id: string;',
      attrs.map(a => '  ' + a.name + (a.required ? '' : '?') + ': ' + tsRow(a) + ';').join('\n'),
      stamps ? '  createdAt: string;\n  updatedAt: string;' : null,
      '}',
      '',
      '// What the create action sends back to the form',
      'export interface FormState {',
      "  status: 'idle' | 'ok' | 'error';",
      '  message: string;',
      '  issues?: { field: string; message: string }[];',
      '}',
      ''
    ]);

    /* ----------------------------------------------- app/api/<plural>/route */
    const routeImports = (errorsList, rules) => [
      "import { NextResponse } from 'next/server';",
      "import { connectToDatabase } from '@/lib/mongodb';",
      'import { ' + errorsList + " } from '@/lib/api-errors';",
      zod ? 'import { ' + rules + ", describeIssues } from '@/lib/validation/" + fileBase + "';" : null,
      'import ' + Model + (ts && !zod ? ', { type ' + Model + 'Doc }' : '') + " from '@/models/" + Model + "';"
    ];
    // TypeScript without Zod: the values are still unchecked here; the Mongoose schema checks and converts them
    const asDoc = ts && !zod ? ' as Partial<' + Model + 'Doc>' : '';
    const createBody = zod
      ? [
        '    const body = await readJson(request);',
        '    const parsed = ' + one + 'Rules.safeParse(body);   // check the data before saving',
        '    if (!parsed.success) {',
        '      return jsonError(400, describeIssues(parsed.error.issues));',
        '    }',
        '    await connectToDatabase();',
        '    const ' + one + ' = await ' + Model + '.create(parsed.data);']
      : [
        '    const body = await readJson(request);',
        '    const data = ' + pickFrom('body') + ';   // only the fields we accept',
        '    await connectToDatabase();',
        '    const ' + one + ' = await ' + Model + '.create(data' + asDoc + ');   // the schema checks the data'];
    const collectionRoute = lines([
      '// ' + base + '  ->  GET the list, POST a new ' + human,
      '// A folder with a route.' + ext + ' file is an API endpoint: this one answers ' + base + '.',
      ...routeImports(zod ? 'errorResponse, jsonError, readJson' : 'errorResponse, readJson', one + 'Rules'),
      '',
      '// GET ' + base + ' -> every ' + human + ', newest first (200)',
      'export async function GET() {',
      '  try {',
      '    await connectToDatabase();',
      '    const ' + many + ' = await ' + Model + '.find().sort(' + sortBy + ');',
      '    return NextResponse.json(' + many + ');',
      '  } catch (err) {',
      '    return errorResponse(err);',
      '  }',
      '}',
      '',
      '// POST ' + base + ' -> create ' + aOne + ' (201)',
      'export async function POST(request' + T(': Request') + ') {',
      '  try {',
      ...createBody,
      '    return NextResponse.json(' + one + ', { status: 201 });',
      '  } catch (err) {',
      '    return errorResponse(err);',
      '  }',
      '}',
      ''
    ]);

    /* ------------------------------------------ app/api/<plural>/[id]/route */
    const ctx = ts ? '{ params }: { params: Promise<{ id: string }> }' : '{ params }';
    const notFound = '      return jsonError(404, ' + q(Model + ' not found') + ');';
    const updateBody = zod
      ? [
        '    const body = await readJson(request);',
        '    const parsed = ' + one + 'UpdateRules.safeParse(body);',
        '    if (!parsed.success) {',
        '      return jsonError(400, describeIssues(parsed.error.issues));',
        '    }',
        '    await connectToDatabase();',
        '    const ' + one + ' = await ' + Model + '.findByIdAndUpdate(',
        '      id,',
        '      parsed.data,']
      : [
        '    const body = await readJson(request);',
        '    const data = ' + pickFrom('body') + ';   // fields left out (undefined) stay as they are',
        '    await connectToDatabase();',
        '    const ' + one + ' = await ' + Model + '.findByIdAndUpdate(',
        '      id,',
        '      data,'];
    const itemRoute = lines([
      '// ' + base + '/[id]  ->  GET, PUT or DELETE one ' + human,
      '// The [id] folder is a dynamic segment: /api/' + plural + '/abc123 arrives as params.id === \'abc123\'.',
      ...routeImports('errorResponse, jsonError, readJson', one + 'UpdateRules'),
      '',
      '// Since Next.js 15, params is a Promise: always await it.',
      '',
      '// GET ' + base + '/[id] -> one ' + human + ' (200), or 404',
      'export async function GET(request' + T(': Request') + ', ' + ctx + ') {',
      '  try {',
      '    const { id } = await params;',
      '    await connectToDatabase();',
      '    const ' + one + ' = await ' + Model + '.findById(id);   // a malformed id throws a CastError (400)',
      '    if (!' + one + ') {',
      notFound,
      '    }',
      '    return NextResponse.json(' + one + ');',
      '  } catch (err) {',
      '    return errorResponse(err);',
      '  }',
      '}',
      '',
      '// PUT ' + base + '/[id] -> update ' + aOne + ', send back the new version (200)',
      'export async function PUT(request' + T(': Request') + ', ' + ctx + ') {',
      '  try {',
      '    const { id } = await params;',
      ...updateBody,
      "      { returnDocument: 'after', runValidators: true }   // the updated " + human + '; check the schema rules',
      '    );',
      '    if (!' + one + ') {',
      notFound,
      '    }',
      '    return NextResponse.json(' + one + ');',
      '  } catch (err) {',
      '    return errorResponse(err);',
      '  }',
      '}',
      '',
      '// DELETE ' + base + '/[id] -> remove ' + aOne + ' (204)',
      'export async function DELETE(request' + T(': Request') + ', ' + ctx + ') {',
      '  try {',
      '    const { id } = await params;',
      '    await connectToDatabase();',
      '    const ' + one + ' = await ' + Model + '.findByIdAndDelete(id);',
      '    if (!' + one + ') {',
      notFound,
      '    }',
      '    return new NextResponse(null, { status: 204 });   // done, no body',
      '  } catch (err) {',
      '    return errorResponse(err);',
      '  }',
      '}',
      ''
    ]);

    /* ------------------------------------------------- app/<plural>/actions */
    const formValue = a => a.type === 'Boolean' ? "formData.get('" + a.name + "') === 'on'" : "field(formData, '" + a.name + "')";
    const actions = lines([
      "'use server';",
      '// Server actions: these functions run on the server, but the form calls them',
      '// like normal functions (Next.js sends the form data for you).',
      '// A "use server" file may only export async functions.',
      '',
      "import { revalidatePath } from 'next/cache';",
      "import { connectToDatabase } from '@/lib/mongodb';",
      zod ? "import { " + one + "Rules } from '@/lib/validation/" + fileBase + "';" : null,
      'import ' + Model + (ts && !zod ? ', { type ' + Model + 'Doc }' : '') + " from '@/models/" + Model + "';",
      ts ? "import type { FormState } from '@/types/" + fileBase + "';" : null,
      '',
      '// An empty input counts as "not given", so the required checks still work',
      'function field(formData' + T(': FormData') + ', name' + T(': string') + ') {',
      '  const value = formData.get(name);',
      "  return value === null || value === '' ? undefined : String(value);",
      '}',
      '',
      '// Called by useActionState with the previous state and the submitted form',
      'export async function create' + Model + '(previous' + T(': FormState') + ', formData' + T(': FormData') + ')' + T(': Promise<FormState>') + ' {',
      '  const data = {',
      attrs.map(a => '    ' + a.name + ': ' + formValue(a) + ',').join('\n'),
      '  };',
      zod ? lines([
        '',
        '  const parsed = ' + one + 'Rules.safeParse(data);',
        '  if (!parsed.success) {',
        '    return {',
        "      status: 'error',",
        "      message: 'Check the fields below.',",
        "      issues: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),",
        '    };',
        '  }']) : null,
      '',
      '  try {',
      '    await connectToDatabase();',
      '    await ' + Model + '.create(' + (zod ? 'parsed.data' : 'data' + asDoc) + ');   // the schema checks and converts the values',
      '  } catch (error) {',
      ts ? '    const err = error as { name?: string; code?: number; errors?: Record<string, { path: string; message: string }> };' : '    const err = error;',
      "    if (err.name === 'ValidationError' && err.errors) {",
      '      return {',
      "        status: 'error',",
      "        message: 'Check the fields below.',",
      '        issues: Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),',
      '      };',
      '    }',
      anyUnique ? "    if (err.code === 11000) {\n      return { status: 'error', message: 'That value is already used: it must be unique.' };\n    }" : null,
      '    console.error(error);',
      "    return { status: 'error', message: 'Could not save. Try again.' };",
      '  }',
      '',
      "  revalidatePath('/" + plural + "');   // the list on /" + plural + ' is out of date: show the new one',
      '  return { status: \'ok\', message: ' + q(words(Model) + ' saved.') + ' };',
      '}',
      '',
      '// Called straight from <form action={delete' + Model + '}>, so it only gets the form data',
      'export async function delete' + Model + '(formData' + T(': FormData') + ') {',
      "  const id = String(formData.get('id') ?? '');",
      '  if (!id) return;',
      '  await connectToDatabase();',
      '  await ' + Model + '.findByIdAndDelete(id);',
      "  revalidatePath('/" + plural + "');",
      '}',
      ''
    ]);

    /* ---------------------------------------------------- app/<plural>/page */
    const cell = a => a.type === 'Boolean' ? "{row." + a.name + " ? 'Yes' : 'No'}"
      : a.type === 'Date' ? '{row.' + a.name + " ? row." + a.name + ".slice(0, 10) : '—'}"
      : a.required ? '{row.' + a.name + '}' : '{row.' + a.name + " ?? '—'}";
    const page = lines([
      '// /' + plural + ': the admin page. A Server Component: it runs on the server,',
      '// so it can read MongoDB directly, without calling the API.',
      "import { connectToDatabase } from '@/lib/mongodb';",
      'import ' + Model + " from '@/models/" + Model + "';",
      ts ? "import type { " + Model + "Row } from '@/types/" + fileBase + "';" : null,
      'import { delete' + Model + " } from './actions';",
      'import ' + Model + "Form from './" + Model + "Form';",
      "import styles from './" + plural + ".module.css';",
      '',
      '// Read the database on every visit (not once at build time)',
      "export const dynamic = 'force-dynamic';",
      '',
      "export const metadata = { title: " + q(pascal(plural.replace(/-/g, ' ')).replace(/([a-z0-9])([A-Z])/g, '$1 $2')) + ' };',
      '',
      'export default async function ' + Model + 'Page() {',
      '  await connectToDatabase();',
      '  const docs = await ' + Model + '.find().sort(' + sortBy + ').lean();',
      '  // Only plain values may be passed on to a Client Component: the JSON round',
      '  // trip turns each ObjectId and Date into a string.',
      '  const rows' + T(': ' + Model + 'Row[]') + ' = JSON.parse(JSON.stringify(docs));',
      '',
      '  return (',
      '    <main className={styles.page}>',
      '      <header className={styles.header}>',
      '        <h1>' + label(plural.replace(/-/g, ' ')) + '</h1>',
      '        <p>{rows.length} saved</p>',
      '      </header>',
      '',
      '      <' + Model + 'Form />',
      '',
      '      {rows.length === 0 ? (',
      '        <p className={styles.empty}>Nothing here yet. Add the first one above.</p>',
      '      ) : (',
      '        <table className={styles.table}>',
      '          <thead>',
      '            <tr>',
      attrs.map(a => '              <th>' + label(a.name) + '</th>').join('\n'),
      stamps ? '              <th>Added</th>' : null,
      '              <th />',
      '            </tr>',
      '          </thead>',
      '          <tbody>',
      '            {rows.map((row) => (',
      '              <tr key={row._id}>',
      attrs.map(a => '                <td>' + cell(a) + '</td>').join('\n'),
      stamps ? '                <td>{row.createdAt.slice(0, 10)}</td>' : null,
      '                <td>',
      '                  <form action={delete' + Model + '}>',
      '                    <input type="hidden" name="id" value={row._id} />',
      '                    <button type="submit" className={styles.delete}>Delete</button>',
      '                  </form>',
      '                </td>',
      '              </tr>',
      '            ))}',
      '          </tbody>',
      '        </table>',
      '      )}',
      '    </main>',
      '  );',
      '}',
      ''
    ]);

    /* ---------------------------------------------------- app/<plural>/Form */
    const input = a => {
      if (a.type === 'Boolean') return '        <input type="checkbox" name="' + a.name + '" />';
      const type = a.type === 'Number' ? 'number' : a.type === 'Date' ? 'date' : 'text';
      return '        <input type="' + type + '" name="' + a.name + '"' + (a.type === 'Number' ? ' step="any"' : '') + (a.required ? ' required' : '') + ' />';
    };
    const form = lines([
      "'use client';",
      '// A Client Component (it uses a hook), so it runs in the browser.',
      "import { useActionState } from 'react';",
      'import { create' + Model + " } from './actions';",
      ts ? "import type { FormState } from '@/types/" + fileBase + "';" : null,
      "import styles from './" + plural + ".module.css';",
      '',
      'const initialState' + T(': FormState') + " = { status: 'idle', message: '' };",
      '',
      'export default function ' + Model + 'Form() {',
      '  // state = what the action returned last time; isPending = saving right now',
      '  const [state, formAction, isPending] = useActionState(create' + Model + ', initialState);',
      '',
      '  return (',
      '    <form action={formAction} className={styles.form}>',
      attrs.map(a => lines([
        '      <label className={' + (a.type === 'Boolean' ? 'styles.check' : 'styles.field') + '}>',
        '        <span>' + label(a.name) + (a.required && a.type !== 'Boolean' ? ' *' : '') + '</span>',
        input(a),
        '      </label>'])).join('\n'),
      '',
      '      <button type="submit" disabled={isPending} className={styles.submit}>',
      "        {isPending ? 'Saving…' : " + q('Add ' + human) + '}',
      '      </button>',
      '',
      '      {state.message && (',
      "        <p className={state.status === 'error' ? styles.error : styles.success}>{state.message}</p>",
      '      )}',
      '      {state.issues && state.issues.length > 0 && (',
      '        <ul className={styles.issues}>',
      '          {state.issues.map((issue) => (',
      '            <li key={issue.field}>{issue.message}</li>',
      '          ))}',
      '        </ul>',
      '      )}',
      '    </form>',
      '  );',
      '}',
      ''
    ]);

    const css = `.page {
  max-width: 60rem;
  margin: 0 auto;
  padding: 2rem 1.25rem 3rem;
}

.header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  border-bottom: 1px solid #e5e7eb;
  padding-bottom: 0.75rem;
  margin-bottom: 1.5rem;
}

.header h1 { margin: 0; font-size: 1.75rem; }
.header p { margin: 0; color: #6b7280; }

.form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: flex-end;
  padding: 1rem;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  margin-bottom: 1.5rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1 1 10rem;
}

.field span, .check span {
  font-size: 0.8rem;
  font-weight: 600;
  color: #4b5563;
}

.field input {
  padding: 0.5rem 0.6rem;
  border: 1px solid #d1d5db;
  border-radius: 0.375rem;
  font: inherit;
}

.check {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding-bottom: 0.55rem;
}

.check input { width: 1.1rem; height: 1.1rem; }

.submit {
  padding: 0.55rem 1.1rem;
  border: 0;
  border-radius: 0.375rem;
  background: #4f46e5;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.submit:hover { background: #4338ca; }
.submit:disabled { opacity: 0.5; cursor: not-allowed; }

.success { color: #047857; flex-basis: 100%; margin: 0; }
.error { color: #b91c1c; flex-basis: 100%; margin: 0; }
.issues { color: #b91c1c; flex-basis: 100%; margin: 0; padding-left: 1.2rem; }

.table {
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  border: 1px solid #e5e7eb;
}

.table th {
  text-align: left;
  font-size: 0.8rem;
  color: #4b5563;
  background: #f9fafb;
  border-bottom: 1px solid #e5e7eb;
  padding: 0.6rem;
}

.table td {
  border-bottom: 1px solid #f3f4f6;
  padding: 0.6rem;
}

.delete {
  border: 1px solid #fecaca;
  background: #fff;
  color: #b91c1c;
  border-radius: 0.375rem;
  padding: 0.25rem 0.6rem;
  cursor: pointer;
}

.delete:hover { background: #fef2f2; }

.empty {
  padding: 2rem;
  text-align: center;
  color: #6b7280;
  border: 1px dashed #d1d5db;
  border-radius: 0.5rem;
}
`;

    /* ------------------------------------------------------- app shell files */
    const layout = lines([
      "import Link from 'next/link';",
      ts ? "import type { Metadata } from 'next';\nimport type { ReactNode } from 'react';" : null,
      "import './globals.css';",
      '',
      '// The root layout wraps every page: <html>, <body> and the navigation bar',
      'export const metadata' + T(': Metadata') + ' = {',
      '  title: { default: ' + q(appName) + ', template: ' + q('%s · ' + appName) + ' },',
      '  description: ' + q('A Next.js app with a ' + human + ' API and MongoDB, generated by nextGen.') + ',',
      '};',
      '',
      'export default function RootLayout({ children }' + T(': { children: ReactNode }') + ') {',
      '  return (',
      '    <html lang="en">',
      '      <body>',
      '        <nav className="site-nav">',
      '          <Link href="/" className="brand">' + appName + '</Link>',
      ui ? '          <Link href="/' + plural + '">' + label(plural.replace(/-/g, ' ')) + '</Link>' : null,
      '          <a href="' + base + '">API</a>',
      '        </nav>',
      '        {children}',
      '      </body>',
      '    </html>',
      '  );',
      '}',
      ''
    ]);

    const endpoints = [
      ['GET', base, 'every ' + human, '200'],
      ['POST', base, 'create ' + aOne, '201'],
      ['GET', base + '/[id]', 'one ' + human, '200 · 404 · 400'],
      ['PUT', base + '/[id]', 'update ' + aOne + ' (send only the fields to change)', '200 · 404 · 400'],
      ['DELETE', base + '/[id]', 'delete ' + aOne, '204 · 404 · 400']
    ];
    const home = lines([
      "import Link from 'next/link';",
      '',
      '// The home page: app/page.' + jsx + ' answers "/"',
      'export default function Home() {',
      '  return (',
      '    <main className="home">',
      '      <h1>' + appName + '</h1>',
      '      <p>',
      '        A Next.js app that keeps ' + plural.replace(/-/g, ' ') + ' in MongoDB.' + (ui ? ' Manage them on the admin page, or use the API.' : ' Use the API below.'),
      '      </p>',
      ui ? '      <p>\n        <Link href="/' + plural + '" className="button">Open the ' + label(plural.replace(/-/g, ' ')) + ' page</Link>\n      </p>' : null,
      '      <h2>API</h2>',
      '      <table>',
      '        <thead>',
      '          <tr><th>Method</th><th>Path</th><th>Does</th></tr>',
      '        </thead>',
      '        <tbody>',
      endpoints.map(e => '          <tr><td><code>' + e[0] + '</code></td><td><code>' + e[1] + '</code></td><td>' + e[2].replace(/[{}<>]/g, '') + '</td></tr>').join('\n'),
      '        </tbody>',
      '      </table>',
      '      <p>',
      '        Try it: <a href="' + base + '">' + base + '</a> shows every ' + human + ' as JSON.',
      '      </p>',
      '    </main>',
      '  );',
      '}',
      ''
    ]);

    const globals = `* { box-sizing: border-box; }

body {
  margin: 0;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: #f3f4f6;
  color: #1f2937;
  line-height: 1.5;
}

a { color: #4f46e5; }

code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }

.site-nav {
  display: flex;
  gap: 1.25rem;
  align-items: center;
  padding: 0.85rem 1.25rem;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
}

.site-nav a { text-decoration: none; font-weight: 500; }
.site-nav .brand { color: #1f2937; font-weight: 700; margin-right: auto; }

.home { max-width: 60rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
.home table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e5e7eb; }
.home th, .home td { text-align: left; padding: 0.55rem 0.7rem; border-bottom: 1px solid #f3f4f6; }
.home th { background: #f9fafb; font-size: 0.85rem; }

.button {
  display: inline-block;
  padding: 0.6rem 1.1rem;
  border-radius: 0.375rem;
  background: #4f46e5;
  color: #fff;
  text-decoration: none;
  font-weight: 600;
}
`;

    /* -------------------------------------------------------- project config */
    const pkgName = kebab(Model) + '-app';
    const deps = { mongoose: '^9.13.0', next: '^16.5.0', react: '^19.3.0', 'react-dom': '^19.3.0' };
    if (zod) deps.zod = '^4.6.0';
    const pkgObj = {
      name: pkgName, version: '0.1.0', private: true,
      description: words(Model) + ' app (Next.js, MongoDB, Mongoose), generated by nextGen',
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      engines: { node: '>=20.9' },
      dependencies: deps
    };
    if (ts) pkgObj.devDependencies = { '@types/node': '^20', '@types/react': '^19', '@types/react-dom': '^19', typescript: '^5' };
    const pkg = JSON.stringify(pkgObj, null, 2) + '\n';

    const nextConfig = ts
      ? "import type { NextConfig } from 'next';\n\nconst nextConfig: NextConfig = {};\n\nexport default nextConfig;\n"
      : "/** @type {import('next').NextConfig} */\nconst nextConfig = {};\n\nexport default nextConfig;\n";
    const paths = { '@/*': ['./' + root + '*'] };
    const tsconfig = JSON.stringify({
      compilerOptions: {
        target: 'ES2017', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: true, skipLibCheck: true, strict: true, noEmit: true,
        esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler', resolveJsonModule: true, isolatedModules: true,
        jsx: 'react-jsx', incremental: true, plugins: [{ name: 'next' }], paths
      },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts', '.next/dev/types/**/*.ts'],
      exclude: ['node_modules']
    }, null, 2) + '\n';
    const jsconfig = JSON.stringify({ compilerOptions: { paths } }, null, 2) + '\n';

    const env = `# Settings for the app, read by Next.js when npm run dev starts.
# This file holds your password: keep it private and never commit it
# (.gitignore already excludes it). Restart npm run dev after changing it.
MONGODB_URI=${uri}
`;
    const envExample = `# Copy this file to .env.local and fill in your own values.
MONGODB_URI=${conn.mode === 'local' ? uri : 'mongodb+srv://<user>:<password>@<cluster-address>/' + ((conn.mode !== 'uri' && conn.database) || '<database>') + '?retryWrites=true&w=majority'}
`;
    const gitignore = 'node_modules/\n.next/\nout/\nbuild/\n.env*\n!.env.example\n*.tsbuildinfo\nnext-env.d.ts\n.DS_Store\n';

    /* --------------------------------------------------------- the file list */
    const files = [];   // [{ path, content, note }] in display order
    const add = (path, content, note) => files.push({ path, content, note });
    add('package.json', pkg, 'dependencies and the dev / build / start scripts');
    add(ts ? 'next.config.ts' : 'next.config.mjs', nextConfig, 'Next.js settings (none needed yet)');
    add(ts ? 'tsconfig.json' : 'jsconfig.json', ts ? tsconfig : jsconfig, 'makes @/ mean the ' + (src ? 'src/' : 'project') + ' folder in imports');
    add('.env.local', env, 'your connection string (private, not committed)');
    add('.env.example', envExample, 'the same setting with placeholders, safe to share');
    add('.gitignore', gitignore, 'keeps node_modules, .next and .env.local out of Git');
    add('README.md', '', 'how to run it, the endpoints, and where every file goes');
    add(root + 'app/layout.' + jsx, layout, 'wraps every page: <html>, <body>, the nav bar');
    add(root + 'app/page.' + jsx, home, 'the home page: /');
    add(root + 'app/globals.css', globals, 'styles for the whole app');
    add(root + 'app/api/' + plural + '/route.' + ext, collectionRoute, 'GET list · POST create  →  ' + base);
    add(root + 'app/api/' + plural + '/[id]/route.' + ext, itemRoute, 'GET · PUT · DELETE one  →  ' + base + '/[id]');
    if (ui) {
      add(root + 'app/' + plural + '/page.' + jsx, page, 'the admin page /' + plural + ' (Server Component)');
      add(root + 'app/' + plural + '/' + Model + 'Form.' + jsx, form, 'the add form (Client Component)');
      add(root + 'app/' + plural + '/actions.' + ext, actions, 'server actions: create and delete');
      add(root + 'app/' + plural + '/' + plural + '.module.css', css, 'styles for this page only (CSS Module)');
    }
    add(root + 'lib/mongodb.' + ext, mongodb, 'one cached MongoDB connection');
    add(root + 'lib/api-errors.' + ext, apiErrors, 'JSON errors: 400, 404, 409, 500');
    if (zod) add(root + 'lib/validation/' + fileBase + '.' + ext, validation, 'Zod rules shared by the API and the form');
    add(root + 'models/' + Model + '.' + ext, modelFile, 'the Mongoose schema and model');
    if (ts && ui) add(root + 'types/' + fileBase + '.ts', typesFile, 'TypeScript types for the pages');

    /* ------------------------------------------------------------- README.md */
    const samples = sampleRecords(attrs, Model);
    const sample = '{ ' + attrs.map(a => '"' + a.name + '": ' + SAMPLE[a.type]).join(', ') + ' }';
    const dbNote = conn.mode === 'local' ? ' (a local MongoDB must be running)' : ' (in Atlas, also allow your IP address under Network Access)';
    const readme = `# ${appName}

A Next.js app (App Router) that stores **${plural.replace(/-/g, ' ')}** in MongoDB with Mongoose: a REST API${ui ? ' and an admin page' : ''},
all in one project. Generated by [nextGen](https://rezaghaeli.github.io/nextGen/).

## Run it

1. Install Node.js 20.9 or newer.
2. Check \`.env.local\`: \`MONGODB_URI\` is your connection string${dbNote}.
3. In this folder:

\`\`\`
npm install
npm run dev
\`\`\`

4. Open ${host}${ui ? ` and click through to **${label(plural.replace(/-/g, ' '))}**, or go straight to ${host}/${plural}` : ''}.

## Endpoints

| Method | Path | Does | Success | Errors |
|---|---|---|---|---|
| GET | \`${base}\` | every ${human} | 200 | |
| GET | \`${base}/[id]\` | one ${human} | 200 | 404 not found, 400 bad id |
| POST | \`${base}\` | create ${aOne} | 201 + the ${human} | 400 invalid data${anyUnique ? ', 409 duplicate' : ''} |
| PUT | \`${base}/[id]\` | update ${aOne} (send only the fields to change) | 200 + the updated ${human} | 404, 400 |
| DELETE | \`${base}/[id]\` | delete ${aOne} | 204 | 404, 400 |

Errors come back as JSON: \`{ "error": { "message": "..." } }\`.

## Where every file goes, and why

In Next.js **folders are routes**: a folder inside \`${root}app/\` is a piece of the URL, a \`page.${jsx}\` in it makes a
page and a \`route.${ext}\` makes an API endpoint. So where a file sits is part of what it does.

| File | What it is |
|---|---|
${files.map(f => '| `' + f.path + '` | ' + f.note.replace(/\|/g, '\\|').replace(/</g, '&lt;') + ' |').join('\n')}

- \`[id]\` (with the square brackets) is a real folder name: it makes a **dynamic segment**, so
  \`${base}/abc123\` reaches \`[id]/route.${ext}\` with \`id = 'abc123'\`.
- \`lib/\` and \`models/\` sit outside \`app/\` because they are not routes: they are shared code.
- \`@/\` in an import means the ${src ? '`src/`' : 'project'} folder (set in \`${ts ? 'tsconfig' : 'jsconfig'}.json\`).
${ui ? `- The admin page reads MongoDB **directly** (it is a Server Component, so it runs on the server). The form saves
  through **server actions** in \`actions.${ext}\`; the API is there for other clients (an API tester, a mobile app, …).
` : ''}
## Sample data

To add some ${plural.replace(/-/g, ' ')}, send **POST** \`${host}${base}\` once with each body below
(in an API tester: Body › raw › JSON). Each one answers 201 with the saved ${human} and its \`_id\`.

${samples.map((r, i) => 'Sample ' + (i + 1) + ':\n\n```json\n' + JSON.stringify(r, null, 2) + '\n```').join('\n\n')}

## Try it (curl, or any API tester such as Thunder Client)

\`\`\`
curl ${host}${base}
curl -X POST ${host}${base} -H "Content-Type: application/json" -d '${sample}'
curl ${host}${base}/<an _id from the list>
curl -X PUT ${host}${base}/<_id> -H "Content-Type: application/json" -d '{ "${attrs[0].name}": ${SAMPLE[attrs[0].type]} }'
curl -X DELETE ${host}${base}/<_id>
\`\`\`

## Things Next.js does differently (all handled in this code)

- **One cached connection** (\`lib/mongodb.${ext}\`): \`npm run dev\` re-runs files on every save, so the connection
  is kept on \`globalThis\` instead of opening a new one each time.
- **\`mongoose.models.${Model} ?? mongoose.model(...)\`**: registering a model twice throws an error after a reload.
- **\`await params\`**: since Next.js 15, \`params\` is a Promise in route handlers and pages.
- **No error middleware**: each route handler catches its errors and calls \`errorResponse()\` from \`lib/api-errors.${ext}\`.
${ui ? `- **Plain data for Client Components**: the page turns each \`ObjectId\` and \`Date\` into a string before the form gets it.
- **\`'use server'\` files** may only export async functions.
` : ''}
## Deploy (for example on Vercel)

Push the folder to GitHub (\`.env.local\` is not included), import the repository in Vercel, and add \`MONGODB_URI\`
under Settings › Environment Variables. In Atlas › Network Access, allow \`0.0.0.0/0\`.
`;
    files.find(f => f.path === 'README.md').content = readme;

    return {
      errors: [], files, folder: pkgName, plural, host, base,
      tests: testPlan({ Model, base, attrs }), samples, createUrl: host + base, adminUrl: ui ? host + '/' + plural : null
    };
  }

  return { build, pluralize, connectionString, validate, pascal, testPlan };
})();

if (typeof module !== 'undefined') module.exports = NextGen;

/* ==================================================================== the page */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const attributesContainer = $('attributesContainer');
  const messageDiv = $('message');
  const output = $('generatedCode');
  let project = null, current = 'README.md', pluralTouched = false;

  function showMessage(msg, type = 'success', keep) {
    messageDiv.textContent = msg;
    messageDiv.className = 'text-center text-sm font-medium mb-4 min-h-5 whitespace-pre-line ' + (type === 'success' ? 'text-green-700' : 'text-red-700');
    clearTimeout(showMessage.t);
    if (!keep) showMessage.t = setTimeout(() => { messageDiv.textContent = ''; }, 5000);
  }

  function addAttributeRow(name = '', type = 'String', required = true, unique = false) {
    const row = document.createElement('div');
    row.className = 'attribute-row flex flex-col sm:flex-row gap-3 items-center p-3 bg-gray-50 rounded-lg border border-gray-200';
    row.innerHTML = `
      <input type="text" placeholder="Attribute name (e.g., price)" aria-label="Attribute name"
             class="attribute-name flex-1 shadow-sm appearance-none border rounded-lg w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none focus:ring-1 focus:ring-indigo-400">
      <select class="attribute-type flex-none w-full sm:w-auto py-2 px-3 border border-gray-300 bg-white rounded-lg shadow-sm focus:outline-none focus:ring-1 focus:ring-indigo-400" aria-label="Attribute type">
        <option value="String">String</option><option value="Number">Number</option>
        <option value="Boolean">Boolean</option><option value="Date">Date</option>
      </select>
      <label class="flex items-center text-gray-700 text-sm">
        <input type="checkbox" class="attribute-required form-checkbox h-5 w-5 text-indigo-600 rounded focus:ring-indigo-500 mr-2">Required
      </label>
      <label class="flex items-center text-gray-700 text-sm">
        <input type="checkbox" class="attribute-unique form-checkbox h-5 w-5 text-indigo-600 rounded focus:ring-indigo-500 mr-2">Unique
      </label>
      <button type="button" class="remove-attribute-btn flex-none bg-red-500 hover:bg-red-600 text-white font-bold py-2 px-3 rounded-lg shadow-sm transition duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2">Remove</button>`;
    row.querySelector('.attribute-name').value = name;
    row.querySelector('.attribute-type').value = type;
    row.querySelector('.attribute-required').checked = required;
    row.querySelector('.attribute-unique').checked = unique;
    row.querySelector('.remove-attribute-btn').addEventListener('click', () => row.remove());
    attributesContainer.appendChild(row);
  }

  function mode() { return document.querySelector('input[name="dbMode"]:checked').value; }
  function showMode() {
    const m = mode();
    $('atlasFields').hidden = m !== 'atlas';
    $('uriFields').hidden = m !== 'uri';
    $('databaseField').hidden = m === 'uri';
  }

  function spec() {
    return {
      model: $('modelName').value,
      plural: $('pluralName').value,
      language: $('language').value,
      srcDir: $('srcDir').checked,
      zod: $('zod').checked,
      ui: $('ui').checked,
      timestamps: $('timestamps').checked,
      connection: { mode: mode(), user: $('mongoUserId').value, password: $('mongoPassword').value, host: $('mongoUri').value,
        database: $('mongoDatabaseName').value, uri: $('mongoFullUri').value },
      attributes: [...attributesContainer.querySelectorAll('.attribute-row')].map(r => ({
        name: r.querySelector('.attribute-name').value, type: r.querySelector('.attribute-type').value,
        required: r.querySelector('.attribute-required').checked, unique: r.querySelector('.attribute-unique').checked }))
    };
  }

  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const METHOD_COLOUR = { GET: 'bg-green-600', POST: 'bg-amber-600', PUT: 'bg-blue-700', DELETE: 'bg-red-600' };

  /* the file tree: folders first, then files, every file at its real path */
  function renderTree() {
    const rootNode = { dirs: new Map(), files: [] };
    project.files.forEach(f => {
      const parts = f.path.split('/');
      let node = rootNode;
      parts.slice(0, -1).forEach(d => {
        if (!node.dirs.has(d)) node.dirs.set(d, { dirs: new Map(), files: [] });
        node = node.dirs.get(d);
      });
      node.files.push({ name: parts[parts.length - 1], path: f.path, note: f.note });
    });
    const out = [`<div class="tree-row font-semibold text-gray-800">${esc(project.folder)}/</div>`];
    (function walk(node, prefix) {
      const entries = [...[...node.dirs].map(([name, n]) => ({ name, n })), ...node.files];
      entries.forEach((e, i) => {
        const last = i === entries.length - 1;
        const guide = `<span class="tree-guide">${esc(prefix + (last ? '└─ ' : '├─ '))}</span>`;
        if (e.n) {
          out.push(`<div class="tree-row">${guide}<span class="text-gray-800 font-semibold">${esc(e.name)}/</span></div>`);
          walk(e.n, prefix + (last ? '   ' : '│  '));
        } else {
          out.push(`<div class="tree-row">${guide}<button type="button" class="tree-file" data-file="${esc(e.path)}" title="${esc(e.note)}">${esc(e.name)}</button></div>`);
        }
      });
    })(rootNode, '');
    $('fileTree').innerHTML = out.join('');
    $('fileTree').querySelectorAll('.tree-file').forEach(b => b.addEventListener('click', () => showFile(b.dataset.file)));
    if (!project.files.some(f => f.path === current)) current = 'README.md';
  }

  function showFile(path) {
    current = path;
    const f = project && project.files.find(x => x.path === path);
    output.value = f ? f.content : '';
    $('filePath').textContent = f ? f.path : '';
    $('fileNote').textContent = f ? f.note : '';
    document.querySelectorAll('.tree-file').forEach(t => t.setAttribute('aria-current', t.dataset.file === path ? 'true' : 'false'));
  }

  function renderTests() {
    $('testList').innerHTML = project.tests.map((t, i) => {
      const url = project.host + t.url.replace(/\{\{id\}\}/g, '<id>');
      const ok = t.expect < 300;
      return `<div class="p-4 bg-gray-50 border border-gray-200 rounded-lg">
        <div class="flex flex-wrap items-center gap-2 mb-1">
          <span class="text-gray-500 font-semibold">${i + 1}.</span>
          <span class="${METHOD_COLOUR[t.method]} text-white text-xs font-bold px-2 py-1 rounded">${t.method}</span>
          <code class="text-sm break-all">${esc(url)}</code>
          <span class="ml-auto text-xs font-bold px-2 py-1 rounded ${ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}">expect ${t.expect}</span>
        </div>
        <p class="text-sm text-gray-700"><strong>${esc(t.name)}.</strong> ${esc(t.why)}</p>
        ${t.body ? `<pre class="mt-2 text-sm bg-white border border-gray-200 rounded p-2 overflow-x-auto">${esc(JSON.stringify(t.body, null, 2))}</pre>` : ''}
      </div>`;
    }).join('');
    $('sampleUrl').textContent = project.createUrl;
    $('adminStep').hidden = !project.adminUrl;
    $('adminUrl').textContent = project.adminUrl || '';
    $('sampleList').innerHTML = project.samples.map((r, i) => `<div class="bg-white border border-gray-200 rounded-lg">
        <div class="flex items-center justify-between px-3 py-1.5 border-b border-gray-200 text-sm text-gray-600">
          <span>Sample ${i + 1}</span>
          <button type="button" class="copy-sample text-indigo-600 hover:text-indigo-800 font-semibold" data-i="${i}">Copy</button>
        </div>
        <pre class="text-sm p-3 overflow-x-auto">${esc(JSON.stringify(r, null, 2))}</pre>
      </div>`).join('');
    document.querySelectorAll('.copy-sample').forEach(b => b.addEventListener('click', async () => {
      await copy(JSON.stringify(project.samples[+b.dataset.i], null, 2));
      b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500);
    }));
    $('testSection').hidden = false;
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
  }

  $('modelName').addEventListener('input', () => {
    if (!pluralTouched) { const p = NextGen.pascal($('modelName').value); $('pluralName').value = p ? NextGen.pluralize(p.charAt(0).toLowerCase() + p.slice(1)).toLowerCase() : ''; }
    pluralHint();
  });
  $('pluralName').addEventListener('input', () => { pluralTouched = $('pluralName').value.trim() !== ''; pluralHint(); });
  function pluralHint() {
    const p = $('pluralName').value.trim().toLowerCase();
    const show = p ? '<code>/api/' + esc(p) + '</code>, the page <code>/' + esc(p) + '</code> and the collection <code>' + esc(p) + '</code>'
      : 'the URL <code>/api/&lt;plural&gt;</code>, the folder names and as the collection name';
    $('pluralHint').innerHTML = 'Filled in for you; change it if needed. Used in ' + show + '.';
  }
  document.querySelectorAll('input[name="dbMode"]').forEach(r => r.addEventListener('change', showMode));
  $('addAttributeBtn').addEventListener('click', () => addAttributeRow());

  $('generateCodeBtn').addEventListener('click', () => {
    const r = NextGen.build(spec());
    if (r.errors.length) { showMessage(r.errors.join('\n'), 'error', true); return; }
    project = r;
    $('outputSection').hidden = false;
    renderTree();
    showFile(current);
    renderTests();
    showMessage('Project generated: ' + r.files.length + ' files. Download it as a .zip, or click a file to read and copy it. How to test it is below.');
  });

  $('copyCodeBtn').addEventListener('click', async () => {
    if (!project) return;
    await copy(output.value);
    showMessage(current + ' copied to the clipboard.');
  });

  $('downloadZipBtn').addEventListener('click', async () => {
    if (!project) return;
    if (typeof JSZip === 'undefined') { showMessage('The .zip library did not load: copy the files one by one instead.', 'error'); return; }
    const zip = new JSZip();
    const dir = zip.folder(project.folder);
    project.files.forEach(f => dir.file(f.path, f.content));
    const blob = await zip.generateAsync({ type: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = project.folder + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showMessage('Downloaded ' + project.folder + '.zip. Unzip it, then run npm install and npm run dev.');
  });

  document.addEventListener('DOMContentLoaded', () => {
    addAttributeRow();
    showMode();
  });
}
