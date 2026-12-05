/**
 * @file generate-ai-docs.mjs
 * Regenerates llms.txt and llms-full.txt from source of truth.
 *
 * Sources:
 *   - src/endpoints.ts  – ENDPOINTS object (key → path)
 *   - src/client.ts     – client method signatures (static in this script)
 *   - src/query.ts      – query helper signatures (static in this script)
 *   - package.json      – package name and version
 *   - oas.json          – OAS version and deployment date
 *
 * Usage: node scripts/generate-ai-docs.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

// ---------------------------------------------------------------------------
// Read source files
// ---------------------------------------------------------------------------

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const oas = JSON.parse(readFileSync(join(root, 'oas.json'), 'utf8'));
const endpointsTs = readFileSync(join(root, 'src/endpoints.ts'), 'utf8');

// ---------------------------------------------------------------------------
// Extract dynamic values
// ---------------------------------------------------------------------------

const oasVersion = oas.info.version;

// The OAS description uses markdown bold (`**date**`) around the deployment date.
// Pattern matches "Last deployment is **YYYY-MM-DD" to extract the date portion.
const deployMatch = oas.info.description.match(/Last deployment is \*{1,2}(\d{4}-\d{2}-\d{2})/);
const deployDate = deployMatch ? deployMatch[1] : '';

// Parse the ENDPOINTS object from endpoints.ts (key -> path).
// Assumption: endpoint paths are written with single quotes (e.g. key: '/path').
// If the source file formatting changes, update the regex below accordingly.
const endpointsBlockMatch = endpointsTs.match(/export const ENDPOINTS = \{([\s\S]*?)\} as const/);
if (!endpointsBlockMatch) {
  throw new Error('Could not find ENDPOINTS object in src/endpoints.ts');
}
const endpointMap = Object.fromEntries(
  [...endpointsBlockMatch[1].matchAll(/^\s+(\w+):\s+['"]([^'"]+)['"]/gm)].map(([, key, path]) => [key, path]),
);

// ---------------------------------------------------------------------------
// Endpoint metadata: categories and TypeScript type names.
// Update this when adding or renaming endpoints.
// ---------------------------------------------------------------------------

/** Maps each ENDPOINTS key to the exported TypeScript type name. */
const ENDPOINT_TYPES = {
  equipment: 'RentmanEquipmentItem',
  equipmentSetsContent: 'RentmanEquipmentSetContent',
  actualContent: 'RentmanActualContent',
  equipmentAssignedSerials: 'RentmanEquipmentAssignedSerial',
  accessories: 'RentmanAccessory',
  stockMovements: 'RentmanStockMovement',
  stockLocations: 'RentmanStockLocation',
  serialNumbers: 'RentmanSerialNumber',
  repairs: 'RentmanRepair',
  contacts: 'RentmanContact',
  contactPersons: 'RentmanContactPerson',
  crew: 'RentmanCrewMember',
  crewAvailabilities: 'RentmanCrewAvailability',
  crewRates: 'RentmanCrewRate',
  projects: 'RentmanProject',
  subProjects: 'RentmanSubProject',
  projectEquipment: 'RentmanProjectEquipment',
  projectEquipmentGroups: 'RentmanProjectEquipmentGroup',
  projectFunctions: 'RentmanProjectFunction',
  projectFunctionGroups: 'RentmanProjectFunctionGroup',
  projectCrew: 'RentmanProjectCrew',
  projectVehicles: 'RentmanProjectVehicle',
  projectRequests: 'RentmanProjectRequest',
  projectRequestEquipment: 'RentmanProjectRequestEquipment',
  projectTypes: 'RentmanProjectType',
  invoices: 'RentmanInvoice',
  invoiceLines: 'RentmanInvoiceLine',
  quotes: 'RentmanQuote',
  payments: 'RentmanPayment',
  costs: 'RentmanCost',
  taxClasses: 'RentmanTaxClass',
  ledgerCodes: 'RentmanLedgerCode',
  rates: 'RentmanRate',
  rateFactors: 'RentmanRateFactor',
  factors: 'RentmanFactor',
  factorGroups: 'RentmanFactorGroup',
  subrentals: 'RentmanSubrental',
  subrentalEquipment: 'RentmanSubrentalEquipment',
  subrentalEquipmentGroups: 'RentmanSubrentalEquipmentGroup',
  appointments: 'RentmanAppointment',
  appointmentCrew: 'RentmanAppointmentCrew',
  vehicles: 'RentmanVehicle',
  timeRegistrations: 'RentmanTimeRegistration',
  timeRegistrationActivities: 'RentmanTimeRegistrationActivity',
  leaveMutations: 'RentmanLeaveMutation',
  leaveRequests: 'RentmanLeaveRequest',
  leaveTypes: 'RentmanLeaveType',
  files: 'RentmanFile',
  fileFolders: 'RentmanFileFolder',
  folders: 'RentmanFolder',
  statuses: 'RentmanStatus',
  projectStatuses: 'RentmanProjectStatus',
  warehouseStatuses: 'RentmanWarehouseStatus',
  contracts: 'RentmanContract',
};

/** Ordered categories for grouped endpoint listings in llms-full.txt. */
const ENDPOINT_CATEGORIES = [
  {
    title: 'Equipment & inventory',
    keys: ['equipment', 'equipmentSetsContent', 'actualContent', 'equipmentAssignedSerials', 'accessories', 'stockMovements', 'stockLocations', 'serialNumbers', 'repairs'],
  },
  {
    title: 'Contacts & people',
    keys: ['contacts', 'contactPersons', 'crew', 'crewAvailabilities', 'crewRates'],
  },
  {
    title: 'Projects',
    keys: ['projects', 'subProjects', 'projectEquipment', 'projectEquipmentGroups', 'projectFunctions', 'projectFunctionGroups', 'projectCrew', 'projectVehicles', 'projectRequests', 'projectRequestEquipment', 'projectTypes'],
  },
  {
    title: 'Finance',
    keys: ['invoices', 'invoiceLines', 'quotes', 'payments', 'costs', 'taxClasses', 'ledgerCodes', 'rates', 'rateFactors', 'factors', 'factorGroups'],
  },
  {
    title: 'Subrentals',
    keys: ['subrentals', 'subrentalEquipment', 'subrentalEquipmentGroups'],
  },
  {
    title: 'Appointments & vehicles',
    keys: ['appointments', 'appointmentCrew', 'vehicles'],
  },
  {
    title: 'Time & leave',
    keys: ['timeRegistrations', 'timeRegistrationActivities', 'leaveMutations', 'leaveRequests', 'leaveTypes'],
  },
  {
    title: 'Files & folders',
    keys: ['files', 'fileFolders', 'folders'],
  },
  {
    title: 'Reference / lookup',
    keys: ['statuses', 'projectStatuses', 'warehouseStatuses', 'contracts'],
  },
];

// ---------------------------------------------------------------------------
// Sanity check: warn about endpoints in endpoints.ts not present in metadata
// ---------------------------------------------------------------------------

for (const key of Object.keys(endpointMap)) {
  if (!ENDPOINT_TYPES[key]) {
    process.stderr.write(`Warning: endpoint key "${key}" in endpoints.ts has no type mapping in this script.\n`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Render a single endpoint line: `- key -> path -> Type` */
function endpointLine(key) {
  const path = endpointMap[key];
  const type = ENDPOINT_TYPES[key];
  if (!path || !type) return null;
  return `- \`${key}\` -> \`${path}\` -> \`${type}\``;
}

/** Flat endpoint list (all categories in order, no category headings). */
function flatEndpointList() {
  return ENDPOINT_CATEGORIES.flatMap(({ keys }) => keys)
    .map(endpointLine)
    .filter(Boolean)
    .join('\n');
}

/** Grouped endpoint list with ### headings (used in llms-full.txt). */
function groupedEndpointList() {
  return ENDPOINT_CATEGORIES.map(({ title, keys }) => {
    const lines = keys.map(endpointLine).filter(Boolean).join('\n');
    return `### ${title}\n\n${lines}`;
  }).join('\n\n');
}

// ---------------------------------------------------------------------------
// Generate llms.txt
// ---------------------------------------------------------------------------

function generateLlmsTxt() {
  return `# ${pkg.name}

Type-safe Rentman REST API connector for Node.js and edge runtimes (Cloudflare Workers), synced to OAS v${oasVersion}.

## When to use

Use this package when you need typed access to Rentman REST resources with:
- endpoint constants (\`ENDPOINTS\`)
- typed responses (\`RentmanCollectionResponse<T>\`, \`RentmanItemResponse<T>\`)
- query helpers for fields/sort/filters
- auto-pagination (\`listAll\`)

## Runtime support

- Node.js 18+
- Edge runtimes with native \`fetch\` (e.g. Cloudflare Workers)

## Install

\`\`\`bash
npm install ${pkg.name}
\`\`\`

## Core exports

- \`createRentmanClient(options)\`
- \`RentmanClient\`
- \`RentmanApiError\`
- \`ENDPOINTS\`
- helpers: \`normalizeToken\`, \`listEquipmentSetContents\`, \`listWithPreservedSlashes\`, \`normalizeEquipmentItem\`, \`NormalizedEquipmentItem\`
- custom field helpers: \`RentmanCustomFieldType\`, \`RentmanCustomFieldTypeMap\`, \`RentmanCustomFieldDefinition\`, \`RentmanCustomRecord\`, \`WithCustomFields\`
- query helpers: \`buildQueryParams\`, \`buildQueryString\`, \`buildRentmanQuery\`, \`projectQuery\`, \`contactQuery\`, \`equipmentQuery\`, \`invoiceQuery\`, \`rel\`, \`notNull\`, \`isNull\`
- scan helper: \`scanAll\`, \`ScanOptions\`, \`ScanResult<T>\`
- lookup cache helpers: \`fetchLookupMap\`, \`fetchStatusCache\`, \`fetchFolderNameCache\`
- resource types from \`src/types.ts\` (e.g. \`RentmanEquipmentItem\`, \`RentmanProject\`, \`RentmanContact\`)

## \`createRentmanClient()\`

\`\`\`ts
import { createRentmanClient } from '${pkg.name}';

const rentman = createRentmanClient({
  token: process.env.RENTMAN_TOKEN!,
  // optional: baseUrl, fetch, retry
});
\`\`\`

Optional retry (off by default): \`retry: { attempts?: number /* default 3 */, baseDelayMs?: number /* default 500 */, maxDelayMs?: number /* default 30000 */ }\`.
Reads (GET) retry on 429/503/504/network errors; writes (POST/PUT/PATCH/DELETE) retry on 429 only.

\`token\` supports either:
- a static string JWT
- a static \`"Bearer ..."\` string (normalized automatically)
- a function \`() => string | Promise<string>\` for token rotation

## OOP resource facades (preferred interface)

Use the OOP resource facades on the client instance for all new implementations.
Low-level endpoint methods (\`list\`, \`listAll\`, \`get\`, \`create\`, \`update\`, \`delete\`, \`listSub\`, \`listAllSub\`, \`scanAll\`) are **deprecated** and kept only for migration compatibility.

\`\`\`ts
// Preferred: OOP facade
const allEquipment = await rentman.equipment.listAll();
const project = await rentman.projects.getById(123);
const subEquipment = await rentman.projects.listEquipment(projectId);

// Deprecated (migration only):
// const allEquipment = await rentman.listAll(ENDPOINTS.equipment);
\`\`\`

Available facades: \`rentman.projects\`, \`rentman.subProjects\`, \`rentman.contacts\`, \`rentman.contactPersons\`, \`rentman.equipment\`, \`rentman.invoices\`, \`rentman.quotes\`, \`rentman.crew\`, \`rentman.vehicles\`, \`rentman.appointments\`, \`rentman.subrentals\`, and more.

Each facade implements \`ResourceApi<T>\`:
- \`.list(query?)\` → \`Promise<RentmanCollectionResponse<T>>\`
- \`.listAll(query?)\` → \`Promise<T[]>\` (auto-paginates, follows cursor)
- \`.getById(id, query?)\` → \`Promise<RentmanItemResponse<T>>\`
- \`.create(body)\` → \`Promise<RentmanItemResponse<T>>\`
- \`.update(id, body)\` → \`Promise<RentmanItemResponse<T>>\`
- \`.delete(id)\` → \`Promise<void>\`

## Low-level client methods (deprecated — migration only)

> ⚠️ These methods are deprecated. Prefer the OOP facades above for all new code.

- \`list<T>(path, query?)\` → \`Promise<RentmanCollectionResponse<T>>\` *(deprecated)*
- \`listAll<T>(path, query?, pageSize = 1500)\` → \`Promise<T[]>\` (auto-paginates) *(deprecated)*
- \`scanAll<T>(client, endpoint, query, options?)\` → \`Promise<{ items: T[]; totalCount: number; limitReached: boolean }>\` *(deprecated)*
- \`normalizeToken(token)\` → \`string\`
- \`listEquipmentSetContents(client, kitId)\` → \`Promise<RentmanEquipmentSetContent[]>\` *(deprecated)*
- \`listWithPreservedSlashes<T>(client, endpoint, query, options?)\` → \`Promise<RentmanCollectionResponse<T>>\`
- \`normalizeEquipmentItem(item)\` → \`NormalizedEquipmentItem\`
- \`listSub<T>(parentPath, parentId, subPath, query?)\` → \`Promise<RentmanCollectionResponse<T>>\` *(deprecated)*
- \`listAllSub<T>(parentPath, parentId, subPath, query?, pageSize = 1500)\` → \`Promise<T[]>\` (auto-paginates) *(deprecated)*
- \`get<T>(path, id, query?)\` → \`Promise<RentmanItemResponse<T>>\` *(deprecated)*
- \`create<TIn, TOut>(path, body)\` → \`Promise<RentmanItemResponse<TOut>>\` *(deprecated)*
- \`update<TIn, TOut>(path, id, body)\` → \`Promise<RentmanItemResponse<TOut>>\` *(deprecated)*
- \`delete(path, id)\` → \`Promise<void>\` *(deprecated)*

All methods throw \`RentmanApiError\` for non-2xx API responses.

## Query helpers

\`\`\`ts
import {
  buildQueryParams,
  buildQueryString,
  buildRentmanQuery,
  projectQuery,
  equipmentQuery,
  contactQuery,
  invoiceQuery,
  rel,
  notNull,
  isNull,
} from '${pkg.name}';

const queryParams = buildQueryParams({
  filters: { 'in_archive[eq]': false },
});
// -> { 'in_archive[eq]': '0' }

const queryString = buildQueryString(
  { filters: { 'status[eq]': '/statuses/3' } },
  { preserveSlashes: true },
);
// -> ?status%5Beq%5D=/statuses/3

const params = buildRentmanQuery({
  fields: ['id', 'name'],
  sort: ['+name'],
  filters: { country: 'gb' },
  relFilters: [rel('distance', 'lte', 300)],
  nullFilters: [notNull('folder'), isNull('archive')],
  limit: 50,
  offset: 0,
});

const projects = projectQuery()
  .startingAfter('2025-01-01')
  .withStatus('/statuses/3')
  .forCustomer('/contacts/10')
  .forProjectType(104)
  .sortByStartDate('desc')
  .fields(['id', 'name', 'planperiod_start'])
  .build();

const equipment = equipmentQuery()
  .notArchived()
  .inFolder('/folders/42')
  .sortByName()
  .build();

const contacts = contactQuery()
  .inCountry('HU')
  .notArchived()
  .sortByName('desc')
  .build();

const invoices = invoiceQuery()
  .withStatus('/statuses/9')
  .forContact('/contacts/12')
  .sortByDate('desc')
  .build();
\`\`\`

- \`rel(field, op, value)\` supports \`lt | lte | gt | gte | neq\`
- \`notNull(field)\` serializes to \`field[isnull]=false\`
- \`isNull(field)\` serializes to \`field[isnull]=true\`

## Preserving slashes in resource-path filters

When a Rentman collection filter value is itself a resource path (for example \`/equipment/4362\`), percent-encoding the slash as \`%2F\` can break Rentman’s parser. Use \`listWithPreservedSlashes()\` for those collection requests.

\`\`\`ts
import {
  ENDPOINTS,
  listWithPreservedSlashes,
  type RentmanEquipmentSetContent,
} from '${pkg.name}';

const query = {
  filters: { 'equipment[eq]': '/equipment/4362' },
};

const { data } = await listWithPreservedSlashes<RentmanEquipmentSetContent>(
  rentman,
  ENDPOINTS.equipmentSetsContent,
  query,
  { limit: 100, offset: 0 },
);
\`\`\`

\`listWithPreservedSlashes()\` still percent-encodes other reserved characters in values; it only leaves \`/\` unescaped for resource-path filters.

## Custom field helpers

Use the custom field helper exports when you want typed names and values for the \`custom\` object:

\`\`\`ts
import {
  type RentmanCustomFieldDefinition,
  type WithCustomFields,
} from '${pkg.name}';

const projectCustomFields: RentmanCustomFieldDefinition[] = [
  { id: 11, name: 'budget', type: 'price' },
  { id: 12, name: 'category', type: 'dropdown' },
  { id: 13, name: 'is_vip', type: 'yes_no' },
];

type ProjectCustom = {
  budget: number;
  category: string;
  is_vip: boolean;
};

type Project = WithCustomFields<
  { id: number; name: string; displayname: string },
  ProjectCustom
>;
\`\`\`

Generated account-specific custom field types:

- Maintain a flat array config in \`custom-fields.config.json\` (one row per custom field export line).
- Grouping key is \`belongs_to\` (model), not nested JSON structure.
- Generate typed interfaces/helpers with:

\`\`\`bash
npx generate-rentman-custom-fields
# or inside this repository:
npm run generate:custom-fields
\`\`\`

- Use \`--config ./path/to/custom-fields.config.json\` when the config file is not in the current working directory.
- Output file: \`src/generated/custom-fields.generated.ts\` (regenerate locally when config changes).

Existing entity generics still work for account-specific \`custom_<number>\` fields:

\`\`\`ts
import { type RentmanEquipmentItem } from '${pkg.name}';

interface EquipmentCustom {
  custom_16?: string;
  custom_88?: number;
}

type MyEquipment = RentmanEquipmentItem<EquipmentCustom>;
\`\`\`

## Error handling

\`\`\`ts
import { RentmanApiError } from '${pkg.name}';

try {
  await rentman.list(ENDPOINTS.equipment, { limit: 50 });
} catch (err) {
  if (err instanceof RentmanApiError) {
    console.error(err.status, err.body);
  }
}
\`\`\`

## Endpoint overview (\`ENDPOINTS\` key -> path -> type)

${flatEndpointList()}

## Lookup cache helpers

- \`fetchLookupMap<T, V>(client, endpoint, query, toEntry)\` → \`Promise<Map<string, V>>\` — generic; builds a Map from all pages, first-wins on duplicate keys
- \`fetchStatusCache(client)\` → \`Promise<{ byName: Map<string, string>; byPath: Map<string, string> }>\` — bidirectional status lookup
- \`fetchFolderNameCache(client)\` → \`Promise<Map<string, string>>\` — folder path → name

For fuller signatures, examples, and caveats, see \`llms-full.txt\` and \`README.md\`.

## Resource path helpers

\`\`\`ts
import { parseResourcePath, resourceId, buildResourcePath, ENDPOINTS } from '${pkg.name}';

parseResourcePath('/contacts/123') // → { entity: 'contacts', id: 123 }
parseResourcePath(null)            // → null

resourceId('/folders/42')          // → 42
resourceId(null)                   // → null

buildResourcePath(ENDPOINTS.contacts, 123) // → '/contacts/123'
\`\`\`

- \`parseResourcePath(path)\` — returns \`{ entity: string; id: number } | null\`
- \`resourceId(path)\` — returns \`number | null\`
- \`buildResourcePath(endpoint, id)\` — type-safe; \`endpoint\` must be a \`RentmanEndpoint\`
`;
}

// ---------------------------------------------------------------------------
// Generate llms-full.txt
// ---------------------------------------------------------------------------

function generateLlmsFullTxt() {
  return `# ${pkg.name} (llms-full)

Machine-oriented reference for AI coding assistants.

## Package

- Name: \`${pkg.name}\`
- Purpose: Type-safe Rentman REST API connector with typed endpoints, typed response wrappers, and query helpers.
- OAS sync: v${oasVersion}${deployDate ? ` (deployment ${deployDate})` : ''}

## Runtime and install

- Runtime: Node.js 18+ and edge runtimes with native \`fetch\` (Cloudflare Workers)
- Install:

\`\`\`bash
npm install ${pkg.name}
\`\`\`

## Main exports

 - Client API: \`createRentmanClient\`, \`RentmanClient\`, \`ResourceApi\`, \`RentmanApiError\`, \`scanAll\`
 - Typed client: \`createTypedClient\`, \`TypedRentmanClient\`, \`CustomFieldMap\`
 - Helper utilities: \`normalizeToken\`, \`listEquipmentSetContents\`, \`listWithPreservedSlashes\`, \`normalizeEquipmentItem\`, \`NormalizedEquipmentItem\`
 - Custom field helpers: \`RentmanCustomFieldType\`, \`RentmanCustomFieldTypeMap\`, \`RentmanCustomFieldDefinition\`, \`RentmanCustomRecord\`, \`WithCustomFields\`
- Endpoint constants: \`ENDPOINTS\`, \`RentmanEndpoint\`
- Query API: \`buildQueryParams\`, \`buildQueryString\`, \`buildRentmanQuery\`, \`rel\`, \`notNull\`, \`isNull\`
- Lookup cache helpers: \`fetchLookupMap\`, \`fetchStatusCache\`, \`fetchFolderNameCache\`
- Types: all resource/entity and response types from package root

## Client creation

Signature:

\`\`\`ts
createRentmanClient(opts: RentmanClientOptions): RentmanClient
\`\`\`

Options:

\`\`\`ts
interface RentmanClientOptions {
  token: string | (() => string | Promise<string>);
  baseUrl?: string; // default: https://api.rentman.net
  fetch?: typeof globalThis.fetch;
  retry?: RetryOptions; // omitted = no retries
}

interface RetryOptions {
  attempts?: number;    // max number of RETRIES (total calls = attempts + 1); 0 disables; default 3
  baseDelayMs?: number; // default 500
  maxDelayMs?: number;  // cap for a single wait; default 30000
}
\`\`\`

Retry behavior (only when \`retry\` is set):

- Reads (\`GET\`, including cursor pages followed via \`next_page_url\`) retry on \`429\`, \`503\`, \`504\` and network errors (fetch rejects).
- Writes (\`POST\`, \`PUT\`, \`PATCH\`, \`DELETE\`) retry **only on \`429\`** — after \`503\`/\`504\`/network errors the write may already have been applied, so it is not repeated.
- Never retried: \`400\`, \`401\`, \`403\`, \`404\`, \`409\`, \`422\`, \`500\` and other statuses.
- Delay before retry \`i\` (0-based): \`baseDelayMs * 2^i + Math.random() * baseDelayMs\`. On \`429\` a valid \`Retry-After\` (whole seconds or HTTP-date) raises the floor (jitter kept); malformed values are ignored; \`Retry-After\` on \`503\`/\`504\` is ignored.
- \`maxDelayMs\` caps every wait; a \`429\` whose \`Retry-After\` exceeds it is thrown immediately.
- A token factory is called again for every attempt.
- When retries are exhausted: \`RentmanApiError\` with the last status/body, or the original network error.
- Invalid \`attempts\` / \`baseDelayMs\` / \`maxDelayMs\` values make \`createRentmanClient\` throw \`RangeError\`.

Usage:

\`\`\`ts
import { createRentmanClient } from '${pkg.name}';

const rentman = createRentmanClient({
  token: process.env.RENTMAN_TOKEN!,
});
\`\`\`

The client also accepts \`"Bearer ..."\` token strings directly and normalizes them internally.

Token rotation usage:

\`\`\`ts
const rentman = createRentmanClient({
  token: async () => await getTokenFromVault(),
});
\`\`\`

## Client methods (signatures + behavior)

### OOP resource facades (preferred interface)

Use the OOP resource facades for all new code. Low-level endpoint methods are **deprecated** (migration-only).

\`\`\`ts
interface ResourceApi<T, TCreate = Partial<T>> {
  list(query?: RentmanQueryOptions): Promise<RentmanCollectionResponse<T>>
  listAll(query?: Omit<RentmanQueryOptions, 'limit' | 'offset'>): Promise<T[]>
  getById(id: number, query?: Pick<RentmanQueryOptions, 'fields'>): Promise<RentmanItemResponse<T>>
  create(body: TCreate): Promise<RentmanItemResponse<T>>
  update(id: number, body: TCreate): Promise<RentmanItemResponse<T>>
  delete(id: number): Promise<void>
}

// Preferred usage:
rentman.projects.listAll()                        // all projects
rentman.equipment.getById(42)                     // single item
rentman.projects.listEquipment(projectId)         // sub-resource

// Available facades:
projects: ResourceApi<RentmanProject>
subProjects: ResourceApi<RentmanSubProject>
contacts: ResourceApi<RentmanContact>
contactPersons: ResourceApi<RentmanContactPerson>
equipment: ResourceApi<RentmanEquipmentItem>
invoices: ResourceApi<RentmanInvoice>
quotes: ResourceApi<RentmanQuote>
crew: ResourceApi<RentmanCrewMember>
vehicles: ResourceApi<RentmanVehicle>
appointments: ResourceApi<RentmanAppointment>
subrentals: ResourceApi<RentmanSubrental>
\`\`\`

### Low-level methods (deprecated — migration only)

> ⚠️ These methods are deprecated. Use OOP facades above for all new implementations.

\`\`\`ts
list<T>(path: RentmanEndpoint, query?: RentmanQueryOptions): Promise<RentmanCollectionResponse<T>> // deprecated
listAll<T>(path: RentmanEndpoint, query?: Omit<RentmanQueryOptions, 'limit' | 'offset'>, pageSize?: number): Promise<T[]> // deprecated
scanAll<T>(
  client: RentmanClient,
  endpoint: RentmanEndpoint,
  query: Omit<RentmanQueryOptions, 'limit' | 'offset'>,
  options?: { pageSize?: number; scanLimit?: number },
): Promise<{ items: T[]; totalCount: number; limitReached: boolean }> // deprecated
normalizeToken(token: string): string
listEquipmentSetContents(client: RentmanClient, kitId: number): Promise<RentmanEquipmentSetContent[]> // deprecated
listWithPreservedSlashes<T>(
  client: RentmanClient,
  endpoint: RentmanEndpoint,
  query: Omit<RentmanQueryOptions, 'limit' | 'offset'>,
  options?: { limit?: number; offset?: number },
): Promise<RentmanCollectionResponse<T>>
normalizeEquipmentItem(item: RentmanEquipmentItem): NormalizedEquipmentItem
listSub<T>(parentPath: RentmanEndpoint, parentId: number, subPath: string, query?: RentmanQueryOptions): Promise<RentmanCollectionResponse<T>> // deprecated
listAllSub<T>(parentPath: RentmanEndpoint, parentId: number, subPath: string, query?: Omit<RentmanQueryOptions, 'limit' | 'offset'>, pageSize?: number): Promise<T[]> // deprecated
get<T>(path: RentmanEndpoint, id: number, query?: Pick<RentmanQueryOptions, 'fields'>): Promise<RentmanItemResponse<T>> // deprecated
create<TInput, TOutput = TInput>(path: RentmanEndpoint, body: TInput): Promise<RentmanItemResponse<TOutput>> // deprecated
update<TInput, TOutput = TInput>(path: RentmanEndpoint, id: number, body: TInput): Promise<RentmanItemResponse<TOutput>> // deprecated
delete(path: RentmanEndpoint, id: number): Promise<void> // deprecated
\`\`\`

Behavior notes:

- \`list\` returns \`{ data, itemCount, limit, offset, next_page_url? }\`
- \`listAll\` auto-paginates and concatenates all pages, following \`next_page_url\` when present
- \`scanAll\` auto-paginates with optional \`scanLimit\`; returns \`{ items, totalCount, limitReached }\`
- \`listWithPreservedSlashes\` preserves \`/\` in resource-path filter values while still encoding other reserved characters
- \`listSub\` builds path-level sub-resource URLs: \`\${parentPath}/\${parentId}\${subPath}\`
- \`listAllSub\` auto-paginates and concatenates all sub-resource pages, following \`next_page_url\` when present
- \`listAll\` / \`listAllSub\` default \`pageSize\` is \`1500\` (Rentman API max; API default remains \`300\`)
- \`get\` supports optional \`fields\` projection
- \`create\` and \`update\` JSON-encode \`body\`
- \`delete\` expects \`204\` and resolves to \`void\`
- Resource facade properties call the same low-level methods with the correct endpoint constants internally

Error behavior:

- Non-2xx API responses throw \`RentmanApiError\`:
  - \`message\`: includes method/path/status
  - \`status\`: HTTP status code
  - \`body\`: parsed JSON response body when possible, else text

## Query builder reference

Types:

\`\`\`ts
type RentmanRelOp = 'lt' | 'lte' | 'gt' | 'gte' | 'neq';

interface RentmanRelFilter {
  field: string;
  op: RentmanRelOp;
  value: string | number;
}

interface RentmanNullFilter {
  field: string;
  isNull: boolean;
}

interface RentmanQueryOptions {
  fields?: string | string[];
  sort?: string | string[];
  filters?: Record<string, string | number | boolean>;
  relFilters?: RentmanRelFilter[];
  nullFilters?: RentmanNullFilter[];
  limit?: number;
  offset?: number;
}

interface BuildQueryOptions {
  preserveSlashes?: boolean;
}
\`\`\`

Typed domain builders (all return \`RentmanQueryOptions\` from \`.build()\`):

\`\`\`ts
projectQuery(): ProjectQueryBuilder
equipmentQuery(): EquipmentQueryBuilder
contactQuery(): ContactQueryBuilder
invoiceQuery(): InvoiceQueryBuilder
\`\`\`

Serialization rules in \`buildQueryParams()\` / \`buildQueryString()\`:

- \`fields\`: array joins with commas
- \`sort\`: array joins with commas
- \`filters\`: key/value as direct query params; boolean values become \`1\` / \`0\`
- \`relFilters\`: \`field[op]=value\`
- \`nullFilters\`: \`field[isnull]=true|false\`
- \`limit\` and \`offset\` emitted if defined
- \`buildQueryString(..., { preserveSlashes: true })\` keeps \`/\` unescaped in values

Helper signatures:

\`\`\`ts
buildQueryParams(opts: RentmanQueryOptions): Record<string, string>
buildQueryString(opts: RentmanQueryOptions, options?: BuildQueryOptions): string
buildRentmanQuery(opts: RentmanQueryOptions): URLSearchParams
rel(field: string, op: RentmanRelOp, value: string | number): RentmanRelFilter
notNull(field: string): RentmanNullFilter
isNull(field: string): RentmanNullFilter
\`\`\`

Helper examples:

\`\`\`ts
import {
  buildQueryParams,
  buildQueryString,
  buildRentmanQuery,
  projectQuery,
  equipmentQuery,
  contactQuery,
  invoiceQuery,
  rel,
  notNull,
  isNull,
} from '${pkg.name}';

const queryParams = buildQueryParams({
  filters: { 'in_archive[eq]': false },
});

const queryString = buildQueryString(
  { filters: { 'status[eq]': '/statuses/3' } },
  { preserveSlashes: true },
);

const params = buildRentmanQuery({
  fields: ['id', 'name'],
  sort: ['+name', '-created'],
  filters: { country: 'gb' },
  relFilters: [rel('creditlimit', 'gt', 1000)],
  nullFilters: [notNull('folder'), isNull('archive')],
  limit: 100,
  offset: 0,
});

const projects = projectQuery()
  .startingAfter('2025-01-01')
  .withStatus('/statuses/3')
  .forCustomer('/contacts/10')
  .forProjectType(104)
  .sortByStartDate('desc')
  .fields(['id', 'name', 'planperiod_start'])
  .build();

const equipment = equipmentQuery()
  .notArchived()
  .inFolder('/folders/42')
  .sortByName()
  .build();

const contacts = contactQuery()
  .inCountry('HU')
  .notArchived()
  .sortByName('desc')
  .build();

const invoices = invoiceQuery()
  .withStatus('/statuses/9')
  .forContact('/contacts/12')
  .sortByDate('desc')
  .build();
\`\`\`

## Preserving slashes in resource-path filters

When a collection filter value is a Rentman resource path such as \`/equipment/4362\`, use \`listWithPreservedSlashes()\` so the path stays readable to the API parser.

\`\`\`ts
import {
  ENDPOINTS,
  listWithPreservedSlashes,
  type RentmanEquipmentSetContent,
} from '${pkg.name}';

const query = {
  filters: { 'equipment[eq]': '/equipment/4362' },
};

const { data } = await listWithPreservedSlashes<RentmanEquipmentSetContent>(
  rentman,
  ENDPOINTS.equipmentSetsContent,
  query,
  { limit: 100, offset: 0 },
);
\`\`\`

\`listWithPreservedSlashes()\` still percent-encodes other reserved characters in values; it only leaves \`/\` unescaped for resource-path filters.

Caveats:

## Custom field helpers

Type exports:

\`\`\`ts
type RentmanCustomFieldType =
  | 'text'
  | 'formatted_text'
  | 'linked_item'
  | 'link'
  | 'phone'
  | 'yes_no'
  | 'color'
  | 'date'
  | 'datetime'
  | 'decimal'
  | 'dropdown'
  | 'integer'
  | 'long_text'
  | 'price';

interface RentmanCustomFieldTypeMap {
  text: string;
  formatted_text: string;
  linked_item: string;
  link: string;
  phone: string;
  yes_no: boolean;
  color: string;
  date: string;
  datetime: string;
  decimal: number;
  dropdown: string;
  integer: number;
  long_text: string;
  price: number;
}

interface RentmanCustomFieldDefinition<T extends RentmanCustomFieldType = RentmanCustomFieldType> {
  id: number;
  name: string;
  type: T;
}

type RentmanCustomRecord = {
  custom?: Record<string, RentmanCustomFieldTypeMap[keyof RentmanCustomFieldTypeMap]>;
};

type WithCustomFields<
  TBase,
  TCustom extends Record<string, RentmanCustomFieldTypeMap[keyof RentmanCustomFieldTypeMap]> = Record<string, never>
> = TBase & { custom?: TCustom };
\`\`\`

Usage:

\`\`\`ts
import {
  createRentmanClient,
  ENDPOINTS,
  type WithCustomFields,
  type RentmanCustomFieldDefinition,
} from '${pkg.name}';

const projectCustomFields: RentmanCustomFieldDefinition[] = [
  { id: 11, name: 'budget', type: 'price' },
  { id: 12, name: 'category', type: 'dropdown' },
  { id: 13, name: 'is_vip', type: 'yes_no' },
];

type ProjectCustom = {
  budget: number;
  category: string;
  is_vip: boolean;
};

type Project = WithCustomFields<
  { id: number; name: string; displayname: string },
  ProjectCustom
>;

const rentman = createRentmanClient({ token: process.env.RENTMAN_TOKEN! });
const { data: projects } = await rentman.list<Project>(ENDPOINTS.projects);
projects[0]?.custom?.budget;
projects[0]?.custom?.is_vip;
\`\`\`

Generated account-specific custom field types:

- Maintain a flat array config in \`custom-fields.config.json\` (one row per custom field export line).
- Grouping key is \`belongs_to\` (model), not nested JSON structure.
- Generate typed interfaces/helpers with:

\`\`\`bash
npx generate-rentman-custom-fields
# or inside this repository:
npm run generate:custom-fields
\`\`\`

- Use \`--config ./path/to/custom-fields.config.json\` when the config file is not in the current working directory.
- Output file: \`src/generated/custom-fields.generated.ts\` (regenerate locally when config changes).

Existing entity generics still work for account-specific \`custom_<number>\` fields:

\`\`\`ts
import { type RentmanEquipmentItem } from '${pkg.name}';

interface EquipmentCustom {
  custom_16?: string;
  custom_57?: string;
  custom_88?: number;
}

type MyEquipment = RentmanEquipmentItem<EquipmentCustom>;
\`\`\`

## Typical usage patterns

Domain resource facades (no \`ENDPOINTS\` in consumer code):

\`\`\`ts
const rentman = createRentmanClient({ token: process.env.RENTMAN_TOKEN! });

await rentman.projects.listAll({ sort: ['-planperiod_start'] });
await rentman.subProjects.getById(101);
await rentman.contacts.create({ displayname: 'Teszt Kft.', email: 'info@teszt.hu' });
await rentman.contactPersons.list();
await rentman.equipment.listAll({ sort: ['+name'] });
await rentman.invoices.getById(55);
await rentman.quotes.list();
await rentman.crew.listAll();
await rentman.vehicles.update(17, { remark: 'Updated via SDK facade' });
await rentman.appointments.delete(31);
await rentman.subrentals.list();
\`\`\`

List with pagination:

\`\`\`ts
import { createRentmanClient, ENDPOINTS, type RentmanEquipmentItem } from '${pkg.name}';

const rentman = createRentmanClient({ token: process.env.RENTMAN_TOKEN! });

const { data, itemCount, limit, offset } = await rentman.list<RentmanEquipmentItem>(ENDPOINTS.equipment, {
  fields: ['id', 'name', 'current_quantity'],
  sort: ['+name'],
  limit: 50,
  offset: 0,
});
\`\`\`

Auto-pagination:

\`\`\`ts
const allProjects = await rentman.listAll(ENDPOINTS.projects, {
  fields: ['id', 'number', 'name'],
  sort: ['-planperiod_start'],
});
\`\`\`

Create/update/delete:

\`\`\`ts
await rentman.create(ENDPOINTS.stockMovements, {
  equipment: '/equipment/42',
  quantity: 10,
  type: 'manual',
});

await rentman.update(ENDPOINTS.equipment, 42, {
  remark: 'Updated via API',
});

await rentman.delete(ENDPOINTS.equipment, 99);
\`\`\`

Helper examples:

\`\`\`ts
import {
  ENDPOINTS,
  listEquipmentSetContents,
  listWithPreservedSlashes,
  normalizeEquipmentItem,
  normalizeToken,
} from '${pkg.name}';

const token = normalizeToken(process.env.RENTMAN_TOKEN!);
const contents = await listEquipmentSetContents(rentman, 3473);
const filteredContents = await listWithPreservedSlashes(rentman, ENDPOINTS.equipmentSetsContent, {
  filters: { 'equipment[eq]': '/equipment/3473' },
});
const normalized = normalizeEquipmentItem((await rentman.get(ENDPOINTS.equipment, 42)).data);
\`\`\`

Error handling:

\`\`\`ts
import { RentmanApiError } from '${pkg.name}';

try {
  await rentman.get(ENDPOINTS.equipment, 42);
} catch (err) {
  if (err instanceof RentmanApiError) {
    console.error(err.status, err.body);
  }
}
\`\`\`

## Endpoint -> path -> type mapping

${groupedEndpointList()}

## Lookup cache helpers

Signatures:

\`\`\`ts
fetchLookupMap<T, V>(
  client: RentmanClient,
  endpoint: RentmanEndpoint,
  query: Omit<RentmanQueryOptions, 'limit' | 'offset'>,
  toEntry: (item: T) => [string, V],
): Promise<Map<string, V>>

fetchStatusCache(
  client: RentmanClient,
): Promise<{ byName: Map<string, string>; byPath: Map<string, string> }>

fetchFolderNameCache(
  client: RentmanClient,
): Promise<Map<string, string>>
\`\`\`

Behavior:

- \`fetchLookupMap\` calls \`client.listAll()\` and maps each item to a \`[key, value]\` tuple via \`toEntry\`. First-wins on duplicate keys.
- \`fetchStatusCache\` builds two Maps: \`byName\` (lowercase name → path) and \`byPath\` (path → display name).
- \`fetchFolderNameCache\` builds a Map of folder resource path → folder name.

Examples:

\`\`\`ts
import { createRentmanClient, ENDPOINTS, fetchLookupMap, fetchStatusCache, fetchFolderNameCache } from '${pkg.name}';

const rentman = createRentmanClient({ token: process.env.RENTMAN_TOKEN! });

// Generic lookup
const taxMap = await fetchLookupMap(rentman, ENDPOINTS.taxClasses, {}, (tc) => [String(tc.id), tc.name]);

// Status lookup — prefix-proof (Rentman splits /statuses into /projectstatuses
// + /warehousestatuses in Q4 2026; the ID space is shared, so compare IDs).
const statuses = await fetchStatusCache(rentman);          // or fetchProjectStatusCache(rentman)
const path  = statuses.byName.get('confirmed');            // "/statuses/3"
const label = statuses.byId.get(3);                        // "Confirmed"
const same  = statuses.nameForPath('/projectstatuses/3');  // "Confirmed" — any prefix resolves

// Comparing a status reference: use statusIdFromPath, NOT string equality.
// A whole-string check such as status === '/statuses/2' turns false for every
// row once the prefix moves — silently, with no error and no failed request.
if (statusIdFromPath(subproject.status) === 2) { /* cancelled */ }

// Folder name lookup
const folderNames = await fetchFolderNameCache(rentman);
const name = folderNames.get('/folders/116'); // "Lighting"
\`\`\`

## Resource path helper reference

Signatures:

\`\`\`ts
parseResourcePath(path: string | null | undefined): { entity: string; id: number } | null
resourceId(path: string | null | undefined): number | null
buildResourcePath(endpoint: RentmanEndpoint, id: number): string
\`\`\`

Behavior:

- \`parseResourcePath\` matches \`/<entity>/<id>\` exactly; returns \`null\` for any other shape including trailing slashes, extra segments, or non-numeric IDs.
- \`resourceId\` extracts the trailing numeric segment; equivalent to \`parseResourcePath(path)?.id ?? null\` but marginally cheaper.
- \`buildResourcePath\` is a type-safe template literal; \`endpoint\` must be a value from \`ENDPOINTS\`.
- All three are null-safe: \`null\` / \`undefined\` / empty string all return \`null\`.

Examples:

\`\`\`ts
import { parseResourcePath, resourceId, buildResourcePath, ENDPOINTS } from '${pkg.name}';

parseResourcePath('/contacts/123')   // → { entity: 'contacts', id: 123 }
parseResourcePath('/contacts')       // → null
parseResourcePath('/contacts/abc')   // → null
parseResourcePath(null)              // → null

resourceId('/folders/42')            // → 42
resourceId('/contacts/0')            // → 0  (id=0 is valid)
resourceId(null)                     // → null

buildResourcePath(ENDPOINTS.contacts, 123)  // → '/contacts/123'
buildResourcePath(ENDPOINTS.equipment, 42)  // → '/equipment/42'
\`\`\`

## Constraints and caveats

- Collection pagination is cursor-based by default; API page size default is 300 and max is 1500.
- API limits (per README): 50,000 requests/day, 10 req/s, 20 concurrent requests.
- \`updateHash\` exists on every entity and can be used for cheap change detection.
- Types are synced to OAS ${oasVersion}; unknown future fields can be accessed with \`WithUnknownFields<T>\`.

## Canonical import paths (important)

Always import from:

\`\`\`ts
'${pkg.name}'
\`\`\`

Do not use historical/incorrect package names.
`;
}

// ---------------------------------------------------------------------------
// Write output files
// ---------------------------------------------------------------------------

writeFileSync(join(root, 'llms.txt'), generateLlmsTxt());
writeFileSync(join(root, 'llms-full.txt'), generateLlmsFullTxt());

console.log('Generated llms.txt and llms-full.txt');
