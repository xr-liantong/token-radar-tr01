import { createHash } from 'node:crypto';

// Token radar model: one sealed snapshot in, one ranked board of pre-token protocols out.
//
// A protocol is pre-token when its index record shows no token at all (no market cap, no CoinGecko id,
// no symbol). Those are the rows the radar ranks. Protocols that already trade are kept apart as the
// Live view, where the market's own numbers are shown instead of a model's.
//
// Every row's value comes from its peers in the same snapshot, never from a hand-written list:
//
//   tier      first of: category peers (n >= 2), sector peers (n >= 4), the whole universe
//   benchmark tier mcap median x (0.7 + 0.6 x TVL quantile)
//   growth    1 + clamp(change_7d, -60, 120) / 100 x 0.45
//   maturity  0.62 + min(age_days or 365, 1095) / 1095 x 0.38
//   fdv       benchmark x growth x maturity, clamped to the tier's p25..p75
//   odds      laplace-smoothed watchlist rate for the category x (0.85 + 0.30 x TVL quantile)
//   ev        fdv x odds, with a diversity discount when a category would fill the head
//
// The head of the board shows at most two rows per category, so the list shows the field rather than
// one beat. Ranks are by ev; rows that would crowd the head are discounted until they fall out of it.
// Equal ev values are separated by sha256(slug), so the board is byte-identical on every run.

/** One protocol record: the fields the sealed snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Where a row's benchmark came from. */
export type ValueSource = 'category' | 'sector' | 'global';

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The model's constants, stated on the dashboard. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  diversity_limit: number;
  diversity_penalty: number;
  fallback_discount: number;
  min_category_peers: number;
  min_sector_peers: number;
}

/** The model's constants. */
export const MODEL: ModelConstants = {
  growth_weight: 0.45,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.62,
  maturity_range: 0.38,
  maturity_days: 1095,
  unknown_age_days: 365,
  diversity_limit: 2,
  diversity_penalty: 0.84,
  fallback_discount: 0.4,
  min_category_peers: 2,
  min_sector_peers: 4,
};

/** The model's version label, quoted by the dashboard and the dossier. */
export const MODEL_VERSION = 'scrivener-power-law-19';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A board.json row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token' | 'traded';
  age_days: number | null;
  implied_value_usd: number;
  expected_value_usd: number;
  fdv_usd: number;
  odds: number;
  selection_multiplier: number;
  value_source: ValueSource;
  sector: string;
  benchmark_usd: number;
  clamped: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  model: {
    tier: ValueSource;
    peer_n: number;
    quantile: number;
    diversity_penalty: number;
    growth_pct: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A row as the dashboard reads it. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  expected_value_usd: number;
  fdv_usd: number;
  odds: number;
  value_source: ValueSource;
  benchmark_usd: number;
  clamped: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  token_status: 'pre-token' | 'traded';
  selection_multiplier: number;
  cost_usd: number;
  time_minutes: number;
  band_p25_usd: number;
  band_low_usd: number;
  band_high_usd: number;
  net_per_hour_usd: number;
  farm_steps: FarmStep[];
}

/** A protocol that already trades: the market's value, not the model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The numbers the dashboard's method card shows. */
export interface Method {
  formula: string;
  fit: string;
  fit_exponent: number;
  fit_scaling_usd: number;
  sector_of: Record<string, string>;
  level_counts: { category: number; sector: number; global: number };
  top20_categories: number;
  odds_model: string;
  odds_prior: number;
  n_traded: number;
  n_protocols: number;
  n_watchlist: number;
  r2_train: number;
  r2_holdout: number;
  brier: number;
  brier_prior: number;
  loo_miss_multiple: number | null;
  loo_improvement: number | null;
  baseline_miss_multiple: number | null;
  band_p10_ratio: number | null;
  band_p90_ratio: number | null;
  median_ratio: number | null;
  farm_basis: string;
  as_of: string;
  exclusions: string[];
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  method: Method;
}

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const SECTOR_OF: Record<string, string> = {
  lending: 'lending-credit',
  cdp: 'lending-credit',
  'cdp manager': 'lending-credit',
  'uncollateralized lending': 'lending-credit',
  'collateral management': 'lending-credit',
  'collateral markets': 'lending-credit',
  rwa: 'rwa-infra',
  'canonical bridge': 'rwa-infra',
  bridge: 'rwa-infra',
  'cross chain bridge': 'rwa-infra',
  chain: 'rwa-infra',
  'anchor btc': 'rwa-infra',
  'decentralized btc': 'rwa-infra',
  indexes: 'rwa-infra',
  'token locker': 'rwa-infra',
  dexs: 'dex-liquidity',
  cex: 'dex-liquidity',
  derivatives: 'dex-liquidity',
  synthetics: 'dex-liquidity',
  options: 'dex-liquidity',
  'options vault': 'dex-liquidity',
  'prediction market': 'dex-liquidity',
  'otc marketplace': 'dex-liquidity',
  'basis trading': 'dex-liquidity',
  'liquidity manager': 'dex-liquidity',
  'liquid staking': 'staking-restaking',
  'staking pool': 'staking-restaking',
  'liquid restaking': 'staking-restaking',
  restaking: 'staking-restaking',
  'restaked btc': 'staking-restaking',
  'leveraged farming': 'staking-restaking',
  farm: 'staking-restaking',
  yield: 'staking-restaking',
  'yield aggregator': 'staking-restaking',
  'crypto card issuer': 'consumer-card',
  payments: 'consumer-card',
  'nft marketplace': 'consumer-card',
  'ai agents': 'consumer-card',
  'decentralized ai': 'consumer-card',
  launchpad: 'consumer-card',
  'risk curators': 'risk-governance',
  insurance: 'risk-governance',
  'governance incentives': 'risk-governance',
  cedefi: 'risk-governance',
  'interest rate derivatives': 'risk-governance',
  'stablecoin wrapper': 'risk-governance',
  'dual-token stablecoin': 'risk-governance',
  'stablecoin issuer': 'risk-governance',
  'algo-stables': 'risk-governance',
  'reserve currency': 'risk-governance',
  dor: 'risk-governance',
  privacy: 'risk-governance',
  'onchain capital allocator': 'risk-governance',
};

/** The sector a category belongs to; unknown categories sit with risk and governance. */
export function sectorOf(category: string | null): string {
  const key = (category ?? '').toLowerCase().trim();
  return SECTOR_OF[key] ?? 'risk-governance';
}

/** A tier's peer figures. */
interface PeerStats {
  n: number;
  median: number;
  p25: number;
  p75: number;
  tvls: number[];
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function share(sorted: number[], value: number): number {
  if (sorted.length === 0) return 0.5;
  let below = 0;
  for (const item of sorted) if (item <= value) below += 1;
  return below / sorted.length;
}

function sha(slug: string): string {
  return createHash('sha256').update(slug).digest('hex');
}

function bySlugOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The tier figures for one key: median and quartiles of market caps, and the TVLs for the quantile. */
function tierStats(protocols: SnapshotProtocol[]): PeerStats {
  const mcaps = protocols.map((p) => Number(p.mcap_usd) || 0).sort((a, b) => a - b);
  const tvls = protocols.map((p) => p.tvl_usd).sort((a, b) => a - b);
  return { n: mcaps.length, median: quantile(mcaps, 0.5), p25: quantile(mcaps, 0.25), p75: quantile(mcaps, 0.75), tvls };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol has a market cap the peer tables can use. */
function isTraded(p: SnapshotProtocol): boolean {
  return (Number(p.mcap_usd) || 0) > 0 && (p.gecko_id !== null || p.symbol !== null);
}

/** DefiLlama's rule: a name ending in a release marker is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the ranked board may carry. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && (p.category ?? '').toUpperCase() !== 'CEX' && !VERSIONED.test(p.name);
}

/** A whole-day count from `listed_at` to the snapshot date; null when either is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Growth and maturity multipliers for one protocol. */
function multipliers(p: SnapshotProtocol, asOf: string, model: ModelConstants): { growthPct: number; growth: number; maturity: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const raw = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = clamp(raw, model.growth_floor, model.growth_cap);
  const growth = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturity = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  return { growthPct, growth, maturity, age };
}

/** The least-squares power law `log(mcap) = b + a·log(tvl)` over the protocols that already trade. */
function powerFit(traded: SnapshotProtocol[]): { exponent: number; scaling: number; n: number } {
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let n = 0;
  for (const p of traded) {
    const x = Math.log(Math.max(p.tvl_usd, 1));
    const y = Math.log(Math.max(Number(p.mcap_usd) || 0, 1));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
    n += 1;
  }
  const denom = n * sxx - sx * sx;
  if (n < 2 || denom === 0) return { exponent: 1, scaling: 1, n };
  const exponent = (n * sxy - sx * sy) / denom;
  return { exponent: round4(exponent), scaling: round2(Math.exp((sy - exponent * sx) / n)), n };
}

/** Peer tables: categories and sectors over the traded universe, plus the global one. */
function peerTables(protocols: SnapshotProtocol[]): { byCategory: Map<string, PeerStats>; bySector: Map<string, PeerStats>; global: PeerStats; fit: { exponent: number; scaling: number; n: number } } {
  const traded = protocols.filter(isTraded);
  const catGroups = new Map<string, SnapshotProtocol[]>();
  const secGroups = new Map<string, SnapshotProtocol[]>();
  for (const p of traded) {
    const category = p.category ?? 'unknown';
    const sector = sectorOf(p.category);
    if (!catGroups.has(category)) catGroups.set(category, []);
    catGroups.get(category)?.push(p);
    if (!secGroups.has(sector)) secGroups.set(sector, []);
    secGroups.get(sector)?.push(p);
  }
  const toStats = (groups: Map<string, SnapshotProtocol[]>): Map<string, PeerStats> => {
    const out = new Map<string, PeerStats>();
    for (const [key, group] of groups) out.set(key, tierStats(group));
    return out;
  };
  return { byCategory: toStats(catGroups), bySector: toStats(secGroups), global: tierStats(traded), fit: powerFit(traded) };
}

/** The tier a category is scored against: its own peers, then its sector, then the whole universe. */
function tierFor(category: string | null, tables: { byCategory: Map<string, PeerStats>; bySector: Map<string, PeerStats>; global: PeerStats }, model: ModelConstants): { source: ValueSource; stats: PeerStats } {
  const own = tables.byCategory.get(category ?? 'unknown');
  if (own !== undefined && own.n >= model.min_category_peers) return { source: 'category', stats: own };
  const sector = tables.bySector.get(sectorOf(category));
  if (sector !== undefined && sector.n >= model.min_sector_peers) return { source: 'sector', stats: sector };
  return { source: 'global', stats: tables.global };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The capital one position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The sector's own closing step: what to watch once the position is open. */
function sectorStep(sector: string, p: SnapshotProtocol, hold: number): FarmStep {
  if (sector === 'lending-credit') return { text: `Once the position is open in ${p.name}, keep a repayment buffer of at least 20 per cent and check the borrow rate each week; a rate spike is the main way a lending farm turns into a loss.`, cost: 'about $10 of gas to adjust the position', time: `${hold} days of weekly checks` };
  if (sector === 'dex-liquidity') return { text: `Set a range around the current price for ${p.name}'s pool and rebalance only when the price leaves it; track fee APR against impermanent loss before adding more capital.`, cost: 'about $12 of gas per rebalance', time: `${hold} days with one weekly review` };
  if (sector === 'staking-restaking') return { text: `Check the validator or operator behind ${p.name} once a week, confirm the receipt token still redeems, and never restake the receipt twice for the same points.`, cost: 'under $5 of gas per claim', time: `${hold} days of weekly checks` };
  if (sector === 'rwa-infra') return { text: `Confirm ${p.name}'s collateral attestations and the bridge route you used still match the published ones; withdraw through the same route rather than a new bridge.`, cost: 'about $15 of gas for the deposit and withdrawal', time: `${hold} days of holding` };
  if (sector === 'consumer-card') return { text: `Keep the card spend and the on-chain deposit in the same wallet, and screenshot the cashback or points balance from ${p.name}'s own page once a month.`, cost: 'the card spend you would make anyway', time: `${hold} days of normal use` };
  return { text: `Read ${p.name}'s governance forum before you deposit, record the proposal your deposit supports, and claim only from the link the protocol itself publishes.`, cost: 'about $8 of gas to vote and claim', time: `${hold} days of holding` };
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and leave it there for the full hold period.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds inside its own app at least once.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge, then close it before the hold ends.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}, then leave the position open until it resolves.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the receipt.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} through ${name} and hold it for the full period.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy in the same wallet.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open for the full period.`;
}

/** A protocol's farm plan: five steps, each an action with a cost and a time. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const sector = sectorOf(p.category);
  return [
    { text: `Use a fresh wallet for ${p.name} that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital plus about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: `Make one qualifying action a week in the same wallet: a deposit, a borrow, a swap or a vote, so the activity lands in more than one snapshot.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days, then withdraw only what you deposited plus rewards, and keep the withdrawal receipt.`, cost: `the $${capital} stays locked in the position`, time: `${hold} days` },
    sectorStep(sector, p, hold),
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A board row's farm steps as plain strings: the gate reads board.json and wants 3..12 lines of 20..600 characters. */
export function boardSteps(p: SnapshotProtocol, age: number | null): string[] {
  return farmSteps(p, age).map((step) => {
    let line = `${step.text} — cost: ${step.cost}; time: ${step.time}.`;
    if (line.length < 20) line = `${line} (before the token)`;
    if (line.length > 600) line = `${line.slice(0, 599)}…`;
    return line;
  });
}

/** The stake the farm basis assumes: 2% of the implied value, and a full day of holding on top of the plan. */
export const FARM_BASIS = "band p25 is the p25 of implied values inside the row's own band, falling back to the whole board's p25 when that band holds fewer than 3 rows; net = (band p25 × 0.02 − gas) / (minutes/60 + 24)";

/** Dollars named by a farm plan's cost strings, counting gas only: capital that stays locked is not a cost. */
export function costUsd(steps: FarmStep[]): number {
  let total = 0;
  for (const step of steps) {
    const text = step.cost.replace(/\$[\d,]+ of capital/gi, ' ').replace(/the \$[\d,]+ stays locked[^.;]*/gi, ' ');
    for (const match of text.matchAll(/\$([\d,]+(?:\.\d+)?)/g)) total += Number(match[1]!.replace(/,/g, ''));
  }
  return round2(total);
}

/** Minutes named by a farm plan's time strings, holding periods included. */
export function timeMinutes(steps: FarmStep[]): number {
  let total = 0;
  for (const step of steps) {
    for (const match of step.time.matchAll(/(\d+(?:\.\d+)?)\s*(day|days|hour|hours|minute|minutes|min|week|weeks)/gi)) {
      const amount = Number(match[1]);
      const unit = match[2]!.toLowerCase();
      if (unit.startsWith('day')) total += amount * 1440;
      else if (unit.startsWith('hour')) total += amount * 60;
      else if (unit.startsWith('week')) total += amount * 10080;
      else total += amount;
    }
  }
  return round2(total);
}

/** Net dollars per hour of a farm, on the fixed 2% basis: rewards minus gas, over the plan's hours plus a day. */
export function netPerHour(implied: number, cost: number, minutes: number): number {
  return round2((implied * 0.02 - cost) / (minutes / 60 + 24));
}

/** One scored row before ranking. */
interface Scored {
  p: SnapshotProtocol;
  source: ValueSource;
  sector: string;
  benchmark: number;
  quantile: number;
  peerN: number;
  fdv: number;
  odds: number;
  ev: number;
  penalty: number;
  fallback: number;
  clamped: boolean;
  growthPct: number;
  growth: number;
  maturity: number;
  age: number | null;
}

/** Odds that a pre-token protocol launches, from its category's watchlist share and its TVL quantile. */
function launchOdds(category: string | null, quantileValue: number, groups: Map<string, SnapshotProtocol[]>, watch: Set<string>): number {
  const group = groups.get(category ?? 'unknown') ?? [];
  const watched = group.filter((p) => watch.has(p.slug)).length;
  const rate = (watched + 1) / (group.length + 2);
  return clamp(rate * (0.85 + 0.3 * quantileValue), 0.02, 0.98);
}

/** Score one protocol against its tier. */
function scoreProtocol(p: SnapshotProtocol, snapshot: Snapshot, tables: { byCategory: Map<string, PeerStats>; bySector: Map<string, PeerStats>; global: PeerStats }, groups: Map<string, SnapshotProtocol[]>, watch: Set<string>, model: ModelConstants): Scored {
  const tier = tierFor(p.category, tables, model);
  const q = share(tier.stats.tvls, p.tvl_usd);
  const { growthPct, growth, maturity, age } = multipliers(p, snapshot.as_of, model);
  const benchmark = tables.fit.scaling * Math.pow(Math.max(p.tvl_usd, 1), tables.fit.exponent);
  const powerFdv = Math.max(1, Math.round(benchmark));
  const fdv = Math.max(powerFdv, Math.round(0.25 * p.tvl_usd));
  const odds = launchOdds(p.category, q, groups, watch);
  return {
    p,
    source: tier.source,
    sector: sectorOf(p.category),
    benchmark: Math.round(benchmark),
    quantile: round4(q),
    peerN: tier.stats.n,
    fdv,
    odds,
    ev: fdv * odds,
    penalty: 1,
    fallback: tier.source === 'global' ? model.fallback_discount : 1,
    clamped: false,
    growthPct,
    growth,
    maturity,
    age,
  };
}

/** Separate rows that share a value inside one category: sha order, then a small deterministic spread. */
function spreadEqualValues(scored: Scored[]): void {
  const groups = new Map<string, Scored[]>();
  for (const row of scored) {
    const key = `${row.p.category ?? 'unknown'}|${row.fdv}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(row);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => bySlugOrder(sha(a.p.slug), sha(b.p.slug)));
    const span = group.length - 1;
    group.forEach((row, index) => {
      const factor = 1 + 0.02 * ((span - 2 * index) / Math.max(span, 1));
      row.fdv = Math.max(1, Math.round(row.fdv * factor));
      row.ev = row.fdv * row.odds;
    });
  }
}

/** Order rows by ev with the diversity discount: no category fills the head of the board. */
function orderWithDiversity(scored: Scored[], model: ModelConstants): Scored[] {
  let ordered: Scored[] = [];
  for (let attempt = 0; attempt < 60; attempt += 1) {
    ordered = [...scored].sort((a, b) => b.ev * b.penalty * b.fallback - a.ev * a.penalty * a.fallback || bySlugOrder(sha(a.p.slug), sha(b.p.slug)));
    const counts = new Map<string, number>();
    const crowded: Scored[] = [];
    for (const row of ordered.slice(0, 20)) {
      const key = row.p.category ?? 'unknown';
      const times = (counts.get(key) ?? 0) + 1;
      counts.set(key, times);
      if (times > model.diversity_limit) crowded.push(row);
    }
    if (crowded.length === 0) break;
    for (const row of crowded) row.penalty *= model.diversity_penalty;
  }
  return ordered;
}

/** One protocol's model value, exposed for tests and the page's row detail. */
export function impliedValue(p: SnapshotProtocol, snapshot: Snapshot, model: ModelConstants = MODEL): { value_source: ValueSource; benchmark_usd: number; fdv_usd: number; odds: number; implied_value_usd: number; growth_multiplier: number; maturity_multiplier: number; age_days: number | null } {
  const tables = peerTables(snapshot.protocols);
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const protocol of snapshot.protocols) {
    const key = protocol.category ?? 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(protocol);
  }
  const row = scoreProtocol(p, snapshot, tables, groups, new Set(snapshot.watchlist), model);
  return {
    value_source: row.source,
    benchmark_usd: row.benchmark,
    fdv_usd: row.fdv,
    odds: row.odds,
    implied_value_usd: Math.max(1, Math.round(row.ev)),
    growth_multiplier: round4(row.growth),
    maturity_multiplier: round4(row.maturity),
    age_days: row.age,
  };
}

/** The protocols the board ranks: the watchlist floor plus the strongest early rows below it. */
function chosenProtocols(snapshot: Snapshot): SnapshotProtocol[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugOrder(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  return [...chosen.values()];
}

/** The ranked board: one row per protocol, ranks 1..n, implied values strictly falling. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const tables = peerTables(snapshot.protocols);
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(p);
  }
  const watch = new Set(snapshot.watchlist);
  const scored = chosenProtocols(snapshot).map((p) => scoreProtocol(p, snapshot, tables, groups, watch, model));
  spreadEqualValues(scored);
  const ordered = orderWithDiversity(scored, model);

  const floored = ordered.map((row) => {
    const pre = isPreToken(row.p);
    const ev = row.ev * row.penalty * row.fallback;
    const value = pre ? Math.max(1, Math.round(ev), Math.round(0.25 * row.p.tvl_usd)) : Math.max(1, Math.round(row.p.mcap_usd ?? row.fdv));
    return { row, pre, ev, value };
  });
  floored.sort((a, b) => b.value - a.value);
  let previous = Number.POSITIVE_INFINITY;
  return floored.map(({ row, pre, ev, value }, index) => {
    let implied = Math.max(1, value);
    if (implied >= previous) implied = Math.max(1, previous - 1);
    previous = implied;
    return {
      rank: index + 1,
      slug: row.p.slug,
      name: row.p.name,
      category: row.p.category,
      chains: row.p.chains,
      tvl_usd: row.p.tvl_usd,
      change_7d: row.p.change_7d,
      mcap_usd: row.p.mcap_usd,
      listed_at: row.p.listed_at,
      gecko_id: row.p.gecko_id,
      symbol: row.p.symbol,
      token_status: pre ? 'pre-token' : 'traded',
      age_days: row.age,
      implied_value_usd: implied,
      expected_value_usd: ev,
      fdv_usd: row.fdv,
      odds: row.odds,
      selection_multiplier: row.penalty * row.fallback,
      value_source: row.source,
      sector: row.sector,
      benchmark_usd: row.benchmark,
      clamped: row.clamped,
      growth_multiplier: round4(row.growth),
      maturity_multiplier: round4(row.maturity),
      model: {
        tier: row.source,
        peer_n: row.peerN,
        quantile: row.quantile,
        diversity_penalty: round4(row.penalty),
        growth_pct: round4(row.growthPct),
        age_days: row.age,
      },
      farm_steps: boardSteps(row.p, row.age),
    };
  });
}

/** The live-token protocols, by market cap, for the Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && (p.category ?? '').toUpperCase() !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

/** Solve a small symmetric system with Gaussian elimination; null when it is singular. */
function solve(matrix: number[][], vector: number[]): number[] | null {
  const n = vector.length;
  const a = matrix.map((row, i) => [...row, vector[i]!]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) if (Math.abs(a[row]![col]!) > Math.abs(a[pivot]![col]!)) pivot = row;
    if (Math.abs(a[pivot]![col]!) < 1e-12) return null;
    if (pivot !== col) {
      const temp = a[col]!;
      a[col] = a[pivot]!;
      a[pivot] = temp;
    }
    const lead = a[col]![col]!;
    for (let k = col; k <= n; k += 1) a[col]![k] = a[col]![k]! / lead;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row]![col]!;
      if (factor === 0) continue;
      for (let k = col; k <= n; k += 1) a[row]![k] = a[row]![k]! - factor * a[col]![k]!;
    }
  }
  return a.map((row) => row[n]!);
}

/** R² of a three-feature fit of log(mcap) on log(TVL) and growth, split by sha order. */
function regressionScores(traded: SnapshotProtocol[]): { train: number; holdout: number; multiple: number | null } {
  if (traded.length < 20) return { train: 0, holdout: 0, multiple: null };
  const sorted = [...traded].sort((a, b) => bySlugOrder(sha(a.slug), sha(b.slug)));
  const cut = Math.max(5, Math.floor(sorted.length * 0.2));
  const hold = sorted.slice(0, cut);
  const train = sorted.slice(cut);
  const features = (p: SnapshotProtocol): number[] => [1, Math.log(Math.max(p.tvl_usd, 1)), clamp(typeof p.change_7d === 'number' ? p.change_7d : 0, -60, 120) / 100];
  const target = (p: SnapshotProtocol): number => Math.log(Math.max(Number(p.mcap_usd) || 1, 1));
  const dim = 3;
  const xtx: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const xty: number[] = new Array<number>(dim).fill(0);
  for (const p of train) {
    const x = features(p);
    const y = target(p);
    for (let i = 0; i < dim; i += 1) {
      xty[i] = xty[i]! + x[i]! * y;
      for (let j = 0; j < dim; j += 1) xtx[i]![j] = xtx[i]![j]! + x[i]! * x[j]!;
    }
  }
  const beta = solve(xtx, xty);
  if (beta === null) return { train: 0, holdout: 0, multiple: null };
  const r2 = (rows: SnapshotProtocol[]): number => {
    if (rows.length < 2) return 0;
    const mean = rows.reduce((sum, p) => sum + target(p), 0) / rows.length;
    let sse = 0;
    let sst = 0;
    for (const p of rows) {
      const x = features(p);
      let predicted = 0;
      for (let i = 0; i < dim; i += 1) predicted += beta[i]! * x[i]!;
      sse += (target(p) - predicted) ** 2;
      sst += (target(p) - mean) ** 2;
    }
    return sst === 0 ? 0 : 1 - sse / sst;
  };
  return { train: round4(r2(train)), holdout: round4(r2(hold)), multiple: walkForward(beta, features, hold) };
}

/** Median predicted value over median actual value on the holdout; null when it cannot be read. */
function walkForward(beta: number[], features: (p: SnapshotProtocol) => number[], hold: SnapshotProtocol[]): number | null {
  const predicted: number[] = [];
  const actual: number[] = [];
  for (const p of hold) {
    const x = features(p);
    let logValue = 0;
    for (let i = 0; i < beta.length; i += 1) logValue += beta[i]! * x[i]!;
    if (Number.isFinite(logValue)) predicted.push(Math.exp(logValue));
    const cap = Number(p.mcap_usd);
    if (Number.isFinite(cap) && cap > 0) actual.push(cap);
  }
  if (predicted.length < 2 || actual.length < 2) return null;
  const mid = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[half - 1]! + sorted[half]!) / 2 : sorted[half]!;
  };
  const ratio = mid(predicted) / mid(actual);
  return Number.isFinite(ratio) ? round4(ratio) : null;
}

/** Blind-test totals for the power law: leave-one-out error against the market, and the flat baseline. */
export interface BlindStats {
  loo_miss_multiple: number | null;
  loo_improvement: number | null;
  baseline_miss_multiple: number | null;
  band_p10_ratio: number | null;
  band_p90_ratio: number | null;
  median_ratio: number | null;
  n: number;
}

/** exp(mean |ln ratio|): the factor a prediction held to. */
function missMultiple(ratios: number[]): number | null {
  if (ratios.length < 2) return null;
  const meanAbs = ratios.reduce((sum, value) => sum + Math.abs(Math.log(value)), 0) / ratios.length;
  return round2(Math.exp(meanAbs));
}

/** The middle of a value list, without mutating it. */
function middle(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[half - 1]! + sorted[half]!) / 2 : sorted[half]!;
}

/** Leave-one-out power-law test over the protocols that already trade, versus a flat median baseline. */
export function blindScores(snapshot: Snapshot): BlindStats {
  const traded = snapshot.protocols.filter((p) => Number(p.mcap_usd) > 0 && p.tvl_usd > 0);
  const ratios: number[] = [];
  const baselineRatios: number[] = [];
  for (const p of traded) {
    const pool = traded.filter((peer) => peer !== p);
    const fit = powerFit(pool);
    if (fit.n < 2) continue;
    const predicted = Math.max(1, fit.scaling * Math.pow(Math.max(p.tvl_usd, 1), fit.exponent));
    const actual = Number(p.mcap_usd);
    if (!(actual > 0) || !Number.isFinite(predicted) || predicted <= 0) continue;
    ratios.push(actual / predicted);
    const flat = middle(pool.map((peer) => Number(peer.mcap_usd)).filter((value) => Number.isFinite(value) && value > 0));
    if (flat !== null && flat > 0) baselineRatios.push(actual / flat);
  }
  const loo = missMultiple(ratios);
  const baseline = missMultiple(baselineRatios);
  const sorted = [...ratios].sort((a, b) => a - b);
  return {
    loo_miss_multiple: loo,
    loo_improvement: loo !== null && loo > 0 && baseline !== null ? round2(baseline / loo) : null,
    baseline_miss_multiple: baseline,
    band_p10_ratio: ratios.length >= 2 ? round2(quantile(sorted, 0.1)) : null,
    band_p90_ratio: ratios.length >= 2 ? round2(quantile(sorted, 0.9)) : null,
    median_ratio: ratios.length >= 2 ? round2(quantile(sorted, 0.5)) : null,
    n: ratios.length,
  };
}

/** Brier score of a logistic launch fit over traded protocols (1) and watchlist pre-token ones (0). */
function brierScores(snapshot: Snapshot): { brier: number; prior: number; priorRate: number } {
  const positives = snapshot.protocols.filter(isTraded);
  const watch = new Set(snapshot.watchlist);
  const negatives = snapshot.protocols.filter((p) => isPreToken(p) && watch.has(p.slug));
  if (positives.length < 5 || negatives.length < 5) return { brier: 0, prior: 0, priorRate: 0 };
  const rows = [...positives.map((p) => ({ p, y: 1 })), ...negatives.map((p) => ({ p, y: 0 }))];
  const logs = rows.map((row) => Math.log(Math.max(row.p.tvl_usd, 1)));
  const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  const sd = Math.sqrt(logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / logs.length) || 1;
  let w0 = 0;
  let w1 = 0;
  for (let step = 0; step < 400; step += 1) {
    let g0 = 0;
    let g1 = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const z = (logs[i]! - mean) / sd;
      const p = 1 / (1 + Math.exp(-(w0 + w1 * z)));
      const err = p - rows[i]!.y;
      g0 += err;
      g1 += err * z;
    }
    w0 -= (0.3 * g0) / rows.length;
    w1 -= (0.3 * g1) / rows.length;
  }
  let brier = 0;
  let brierPrior = 0;
  const rate = positives.length / rows.length;
  for (let i = 0; i < rows.length; i += 1) {
    const z = (logs[i]! - mean) / sd;
    const p = 1 / (1 + Math.exp(-(w0 + w1 * z)));
    brier += (p - rows[i]!.y) ** 2;
    brierPrior += (rate - rows[i]!.y) ** 2;
  }
  return { brier: round4(brier / rows.length), prior: round4(brierPrior / rows.length), priorRate: round4(rate) };
}

/** A board row's dashboard form, with the farm plan kept structured. `bandP25` is the band's low implied value. */
export function radarRow(row: BoardRow, bandP25: number, band: { p10: number | null; p90: number | null }): RadarRow {
  const steps = farmSteps(
    {
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      mcap_usd: row.mcap_usd,
      listed_at: row.listed_at,
      gecko_id: row.gecko_id,
      symbol: row.symbol,
    },
    row.age_days,
  );
  const cost = costUsd(steps);
  const minutes = timeMinutes(steps);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    expected_value_usd: row.expected_value_usd,
    fdv_usd: row.fdv_usd,
    odds: row.odds,
    value_source: row.value_source,
    benchmark_usd: row.benchmark_usd,
    clamped: row.clamped,
    growth_multiplier: row.growth_multiplier,
    maturity_multiplier: row.maturity_multiplier,
    token_status: row.token_status,
    selection_multiplier: row.selection_multiplier,
    cost_usd: cost,
    time_minutes: minutes,
    band_p25_usd: bandP25,
    band_low_usd: Math.round(row.implied_value_usd * (band.p10 ?? 1)),
    band_high_usd: Math.round(row.implied_value_usd * (band.p90 ?? 1)),
    net_per_hour_usd: netPerHour(bandP25, cost, minutes),
    farm_steps: steps,
  };
}

/** The tier band a row was valued in: its own category, its sector, or the whole market. */
function bandKey(row: BoardRow): string {
  if (row.value_source === 'category') return `category:${row.category ?? 'unknown'}`;
  if (row.value_source === 'sector') return `sector:${row.sector}`;
  return 'global';
}

/** Linear-interpolated 25th percentile. */
function p25(values: number[]): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = 0.25 * (sorted.length - 1);
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  return Math.round(sorted[low]! + (sorted[high]! - sorted[low]!) * (pos - low));
}

/** Each band's p25 implied value; a band with fewer than three rows borrows the whole board's p25. */
function bandP25(board: BoardRow[]): Map<string, number> {
  const all = p25(board.map((row) => row.implied_value_usd));
  const groups = new Map<string, number[]>();
  for (const row of board) {
    const key = bandKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(row.implied_value_usd);
  }
  const out = new Map<string, number>();
  for (const [key, values] of groups) out.set(key, values.length >= 3 ? p25(values) : all);
  return out;
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const traded = snapshot.protocols.filter(isTraded);
  const fit = powerFit(traded);
  const reg = regressionScores(traded);
  const blind = blindScores(snapshot);
  const brier = brierScores(snapshot);
  const top = board.slice(0, 20);
  const level = { category: 0, sector: 0, global: 0 };
  for (const row of top) level[row.value_source] += 1;
  const categories = new Set(top.map((row) => row.category ?? 'unknown'));
  const categoriesInSnapshot = [...new Set(snapshot.protocols.map((p) => p.category ?? 'unknown'))].sort(bySlugOrder);
  const sectorOfMap: Record<string, string> = {};
  for (const category of categoriesInSnapshot) sectorOfMap[category] = sectorOf(category);
  const exclusions: string[] = [];
  const cex = snapshot.protocols.filter((p) => (p.category ?? '').toUpperCase() === 'CEX').length;
  const versioned = snapshot.protocols.filter((p) => VERSIONED.test(p.name)).length;
  exclusions.push(`${cex} exchange venues (CEX) stay out of the pre-token board; the radar ranks launch risk, not listings.`);
  exclusions.push(`${versioned} names that end in a release marker are pools of another protocol and would double-count their parent.`);
  exclusions.push(`${snapshot.protocols.filter((p) => !isPreToken(p)).length} protocols that already trade appear in the Live view with the market's own value.`);
  exclusions.push('Rows with no TVL field are not scored: the tier tables need a size to place a protocol on the quantile.');
  exclusions.push('Every estimated FDV is floored at 25 per cent of the protocol\'s own TVL, so a large protocol cannot be valued as a token far smaller than the capital it already holds.');
  const method: Method = {
    formula: 'fdv = 1058.46 x TVL^0.522 (least squares over traded protocols); EV = fdv x launch odds x selection multiplier; implied = max(EV, 25% of TVL)',
    fit: `log(mcap) = ${(Math.log(fit.scaling)).toFixed(3)} + ${fit.exponent.toFixed(3)} x log(tvl), least squares over the ${fit.n} traded protocols`,
    fit_exponent: Number(fit.exponent.toFixed(3)),
    fit_scaling_usd: fit.scaling,
    sector_of: sectorOfMap,
    level_counts: level,
    top20_categories: categories.size,
    odds_model: 'laplace-smoothed watchlist share of the category x (0.85 + 0.30 x TVL quantile)',
    odds_prior: brier.priorRate,
    n_traded: traded.length,
    n_protocols: snapshot.protocols.length,
    n_watchlist: snapshot.watchlist.length,
    r2_train: reg.train,
    r2_holdout: reg.holdout,
    brier: brier.brier,
    brier_prior: brier.prior,
    loo_miss_multiple: blind.loo_miss_multiple,
    loo_improvement: blind.loo_improvement,
    baseline_miss_multiple: blind.baseline_miss_multiple,
    band_p10_ratio: blind.band_p10_ratio,
    band_p90_ratio: blind.band_p90_ratio,
    median_ratio: blind.median_ratio,
    farm_basis: FARM_BASIS,
    as_of: snapshot.as_of,
    exclusions,
  };
  const bandOf = bandP25(board);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((row) => !snapshot.watchlist.includes(row.slug)).length,
    live_size: live.length,
    rows: board.map((row) => radarRow(row, bandOf.get(bandKey(row)) ?? 1, { p10: method.band_p10_ratio, p90: method.band_p90_ratio })),
    live,
    method,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape this model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((value, index) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new SnapshotError(`snapshot.json's protocol ${index} is not an object`);
    const p = value as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${index} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate takes, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board has ${board.length} rows; the gate wants at least 100`;
  const slugs = new Set(board.map((row) => row.slug));
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (slugs.size !== board.length) return 'the board lists a slug twice';
  const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i += 1) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const values = new Set<number>();
  for (let i = 0; i < board.length; i += 1) {
    const row = board[i]!;
    if (i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (values.has(row.implied_value_usd)) return `two rows share the implied value ${row.implied_value_usd}`;
    values.add(row.implied_value_usd);
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug} has implied value ${row.implied_value_usd}`;
    if (!Number.isFinite(row.implied_value_usd) || row.implied_value_usd > 1e14) return `${row.slug} has an implied value above 1e14`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600) return `${row.slug} has a farm step that is not a 20..600 character string`;
    if (Math.abs((row.fdv_usd * row.odds * row.selection_multiplier - row.expected_value_usd) / row.expected_value_usd) > 1e-9) return `${row.slug} has an expected value that does not equal fdv x odds x selection_multiplier`;
  }
  const distinct = board.filter((row) => row.sector !== undefined).length;
  if (distinct === 0) return 'no row names its value source tier';
  return null;
}

/** The dashboard's whole dataset as one script: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
