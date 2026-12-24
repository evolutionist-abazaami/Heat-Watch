// Runs the Supabase migration on a real PostGIS engine (PGlite). Uses node:test in one process with
// lazy WebAssembly compilation, because the engine needs about 1 GB. Run with: npm run test:db
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';

const json = (p) => JSON.parse(readFileSync(`public/data/${p}`, 'utf8'));
let db;
const publish = (folder, catalog = json('catalog.json')) =>
  db.query('select publish_release($1, $2, $3, $4, $5)', [folder, catalog, json('boundary.geojson'), json('hotspots.geojson'), json('places.geojson')]);

before(async () => {
  db = await PGlite.create({ extensions: { postgis } });
  // The parts of a Supabase project that the migration relies on.
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean); create schema if not exists extensions;`);
  await db.exec(readFileSync('supabase/migrations/0001_heat_watch.sql', 'utf8'));
});

test('round-trips a release into the shape the app reads, as the public role', async () => {
  await publish('a');
  await publish('b');
  await db.exec('set role anon');
  const { rows } = await db.query('select current_release() r');
  await db.exec('reset role');
  const { r } = rows[0];
  assert.equal(r.folder, 'b');
  assert.deepEqual(r.catalog, json('catalog.json'));
  assert.deepEqual(r.hotspots.features.map((f) => f.properties), json('hotspots.geojson').features.map((f) => f.properties));
  assert.equal(r.places.features.length, json('places.geojson').features.length);
  assert.match(r.boundary.features[0].geometry.type, /Polygon/);
});

test('does not let the public key write', async () => {
  await db.exec('set role anon');
  await assert.rejects(publish('c'), /permission denied/);
  await assert.rejects(db.exec("insert into places values (1, 'x', 'y', null)"), /permission denied|row-level/);
  await db.exec('reset role');
});

test('rejects statistics on an unavailable period and keeps the old release', async () => {
  const bad = json('catalog.json');
  bad.periods.find((x) => x.status === 'ok').status = 'unavailable';
  await assert.rejects(publish('d', bad), /check constraint/);
  const { rows } = await db.query('select folder from releases where is_current');
  assert.deepEqual(rows, [{ folder: 'b' }]);
});
